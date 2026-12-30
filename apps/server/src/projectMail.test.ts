import { describe, expect, it, vi } from 'vitest';
import { openDatabase } from './db';
import type { Email, Mailer } from './mailer';
import { EMAILS_PER_ACCOUNT, EMAILS_PER_PROJECT, ProjectMail } from './projectMail';
import { SqliteUsers } from './users';

function setup(db = openDatabase(':memory:')) {
  const sent: Email[] = [];
  const mailer: Mailer = { delivers: true, send: async (e) => void sent.push(e) };
  let now = 1_000_000;
  const users = { ownerOf: (id: string) => (id.startsWith('p') ? { id: 'u1', email: 'owner@example.com', confirmed: id !== 'pending' } : undefined) };
  const mail = () => new ProjectMail({ mailer, users, db, publicUrl: 'https://blocks.test', now: () => now });
  return { sent, mail: mail(), another: mail, later: (seconds: number) => void (now += seconds * 1000) };
}

const hello = { subject: 'Hi', text: 'There' };

describe('email from a project', () => {
  it('goes to the owner, saying which app sent it', async () => {
    const { mail, sent } = setup();
    await mail.send('p1', { subject: 'New\r\nsign-up', text: 'Ada', projectName: 'Guests' });
    expect(sent).toEqual([
      { to: 'owner@example.com', subject: 'New sign-up', text: 'Ada\n\n--\nSent by your app “Guests” on Code Blocks (https://blocks.test).' },
    ]);
  });

  it('isn’t sent for a project nobody owns', async () => {
    const { mail, sent } = setup();
    await expect(mail.send('nobody', hello)).rejects.toThrow('doesn’t belong to an account');
    expect(sent).toEqual([]);
  });

  it('isn’t sent to an address that wasn’t confirmed', async () => {
    const { mail, sent } = setup();
    await expect(mail.send('pending', hello)).rejects.toThrow('Confirm your email address first');
    expect(sent).toEqual([]);
  });

  it('stops a project at its daily number, also from another server, until a day has passed', async () => {
    const { mail, another, later, sent } = setup();
    for (let i = 0; i < EMAILS_PER_PROJECT.count; i++) await mail.send('p1', hello);
    await expect(another().send('p1', hello)).rejects.toThrow('This project has sent 20 emails in the last day');
    expect(sent).toHaveLength(20);
    later(EMAILS_PER_PROJECT.seconds);
    await mail.send('p1', hello);
    expect(sent).toHaveLength(21);
  });

  it('stops an account however many projects it spreads them over', async () => {
    const { mail, sent } = setup();
    for (let i = 0; i < EMAILS_PER_ACCOUNT.count; i++) await mail.send(`p${i % 5}`, hello);
    await expect(mail.send('p9', hello)).rejects.toThrow('Your apps have sent 50 emails');
    expect(sent).toHaveLength(50);
  });

  it('says so when the mail server refuses', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const users = { ownerOf: () => ({ id: 'u', email: 'a@b.co', confirmed: true }) };
    const mail = new ProjectMail({ mailer: { delivers: true, send: () => Promise.reject(new Error('down')) }, users });
    await expect(mail.send('p1', hello)).rejects.toThrow('The email couldn’t be sent.');
    log.mockRestore();
  });
});

describe('the owner of a project', () => {
  it('is the account that claimed it', async () => {
    const users = new SqliteUsers(openDatabase(':memory:'));
    expect(users.ownerOf('p1')).toBeUndefined();
    const ada = (await users.create('ada@example.com', 'a long password'))!;
    users.claimProject('p1', ada.id);
    expect(users.ownerOf('p1')).toEqual({ id: ada.id, email: 'ada@example.com', confirmed: false });
  });
});
