import { expect, test } from './support/fixtures';
import { build } from './support/projects';

/** One block in a group, and a comment off to the side. */
function commented() {
  const b = build('Comments');
  b.node('action.toast', { message: 'Hi' }, { x: 40, y: 60 });
  const project = b.project;
  project.graph.notes = [
    { id: 'frame', kind: 'frame', position: { x: 0, y: 0 }, width: 420, height: 320, text: 'Greeting' },
    { id: 'note', kind: 'note', position: { x: 520, y: 0 }, width: 220, height: 110, text: 'why' },
  ];
  return project;
}

test('a group is copied with its blocks, and a comment on its own', async ({ appNoBoot: app, seed, page }) => {
  await seed(commented());
  await app.goto();
  await app.tab('Logic');
  const frames = page.locator('.react-flow__node-frame');
  const notes = page.locator('.react-flow__node-note');

  await notes.locator('.note-header').click();
  await page.keyboard.press('ControlOrMeta+c');
  await expect(page.getByText(/Copied a comment\./)).toBeVisible();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(notes).toHaveCount(2);
  await expect(app.blocks).toHaveCount(1);

  // Beside the title field, which has its own right-click menu.
  const beside = async () => ({ x: (await frames.locator('.note-header').boundingBox())!.width - 20, y: 8 });
  await frames.locator('.note-header').click({ button: 'right', position: await beside() });
  await page.getByRole('menuitem', { name: 'Duplicate with its blocks' }).click();
  await expect(frames).toHaveCount(2);
  await expect(app.blocks).toHaveCount(2);

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(frames).toHaveCount(1);
  await expect(app.blocks).toHaveCount(1);

  await frames.locator('.note-header').click({ position: await beside() });
  await page.keyboard.press('ControlOrMeta+x');
  await expect(frames).toHaveCount(0);
  await expect(app.blocks).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+v');
  await expect(frames).toHaveCount(1);
  await expect(app.blocks).toHaveCount(1);
});

test('a comment’s colour and size can be changed with the keyboard, and are saved', async ({ appNoBoot: app, seed, page }) => {
  await seed(commented());
  await app.goto();
  await app.tab('Logic');
  const note = page.locator('.react-flow__node-note');

  // Selected from the keyboard.
  await note.focus();
  await page.keyboard.press('Enter');
  const blue = page.getByRole('button', { name: 'Blue' });
  await blue.focus();
  await page.keyboard.press('Enter');
  await expect(blue).toHaveAttribute('aria-pressed', 'true');
  await expect(note.locator('.graph-note')).toHaveClass(/note-blue/);
  const size = () => note.evaluate((el) => [(el as HTMLElement).offsetWidth, (el as HTMLElement).offsetHeight]);
  await page.getByRole('button', { name: 'Wider' }).press('Enter');
  await page.getByRole('button', { name: 'Taller' }).press('Enter');
  await expect.poll(size).toEqual([240, 130]);

  await app.waitForSave();
  await app.reload();
  await app.tab('Logic');
  await expect(note.locator('.graph-note')).toHaveClass(/note-blue/);
  await expect.poll(size).toEqual([240, 130]);
});
