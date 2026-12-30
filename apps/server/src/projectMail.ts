// The email a project's workflows send (*Email me* blocks). It goes only to the
// account that owns the project, so an app can't be used to write to anyone
// else, and only so often.

import type { DatabaseSync } from 'node:sqlite';
import { MemoryCounts, RateLimiter, SqliteCounts, waitText, type Limit } from './limits';
import type { Mailer } from './mailer';

export const EMAILS_PER_PROJECT: Limit = { count: 20, seconds: 24 * 60 * 60 };
/** Also per account, however many projects it has. */
export const EMAILS_PER_ACCOUNT: Limit = { count: 50, seconds: 24 * 60 * 60 };

const MAX_SUBJECT = 200;
const MAX_TEXT = 10_000;

/** A reason an email wasn't sent, worded for the person whose app it is. */
export class MailRefused extends Error {}

export interface ProjectMailOptions {
  mailer: Mailer;
  users: { ownerOf(projectId: string): { id: string; email: string; confirmed: boolean } | undefined };
  /** Where the counts are kept, to share them between servers; in memory without it. */
  db?: DatabaseSync;
  /** Where the editor is, for the line under each email (PUBLIC_URL). */
  publicUrl?: string;
  now?: () => number;
}

export interface ProjectEmail {
  subject: string;
  text: string;
  projectName?: string;
}

export class ProjectMail {
  private projects: RateLimiter;
  private accounts: RateLimiter;

  constructor(private opts: ProjectMailOptions) {
    const limiter = (name: string, limit: Limit) =>
      new RateLimiter(limit, opts.now ?? Date.now, opts.db ? new SqliteCounts(opts.db, name) : new MemoryCounts());
    this.projects = limiter('projectEmail', EMAILS_PER_PROJECT);
    this.accounts = limiter('accountEmail', EMAILS_PER_ACCOUNT);
  }

  /** Emails the project's owner. `delivered` is false on a server that only writes email to its log. */
  async send(projectId: string, { subject, text, projectName }: ProjectEmail): Promise<{ delivered: boolean }> {
    const owner = this.opts.users.ownerOf(projectId);
    if (!owner) throw new MailRefused('This project doesn’t belong to an account, so there’s nobody to email. Sign in and deploy it again.');
    if (!owner.confirmed) {
      throw new MailRefused('Confirm your email address first: open the 👤 menu and use the link we send you.');
    }
    const full = this.accounts.wait(owner.id);
    if (full) throw this.tooMany('Your apps have', EMAILS_PER_ACCOUNT, full);
    const wait = this.projects.take(projectId);
    if (wait) throw this.tooMany('This project has', EMAILS_PER_PROJECT, wait);
    const accountWait = this.accounts.take(owner.id);
    if (accountWait) throw this.tooMany('Your apps have', EMAILS_PER_ACCOUNT, accountWait);

    const from = projectName ? `your app “${projectName}”` : 'one of your apps';
    const where = this.opts.publicUrl ? ` (${this.opts.publicUrl})` : '';
    try {
      await this.opts.mailer.send({
        to: owner.email,
        subject: subject.replace(/\s+/g, ' ').trim().slice(0, MAX_SUBJECT) || 'A message from your app',
        text: `${text.slice(0, MAX_TEXT)}\n\n--\nSent by ${from} on Code Blocks${where}.`,
      });
    } catch (err) {
      console.error(`Couldn’t send an email for project ${projectId}:`, err);
      throw new MailRefused('The email couldn’t be sent. Try again later.');
    }
    return { delivered: this.opts.mailer.delivers };
  }

  private tooMany(who: string, limit: Limit, wait: number) {
    return new MailRefused(`${who} sent ${limit.count} emails in the last day, which is the most allowed. Try again in ${waitText(wait)}.`);
  }
}
