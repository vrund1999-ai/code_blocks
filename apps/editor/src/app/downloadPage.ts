// Downloads the open app as a web page of its own (QE-7).

import { needsServer, standalonePage } from '../model/standalonePage';
import type { Project } from '../model/types';
import { pushToast } from '../runtime/runtimeStore';

export async function downloadPage(project: Project) {
  pushToast('Making the web page…');
  try {
    const page = standalonePage(project, await import('virtual:standalone-runtime'));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
    link.download = `${project.name.replace(/[^\w\- ]+/g, '').trim() || 'app'}.html`;
    link.click();
    URL.revokeObjectURL(link.href);
    const missing = needsServer(project);
    if (missing.length) pushToast(`This app uses ${missing.join(' and ')}, which don’t work in a downloaded page.`, 'error', 8000);
  } catch {
    pushToast('Couldn’t make the web page. Check your connection and try again.', 'error', 5000);
  }
}
