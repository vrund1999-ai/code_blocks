// The web page a downloaded app is: the runtime and the project in one file.

import type { Project } from './types';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function standalonePage(project: Project, runtime: { js: string; css: string }): string {
  // Nothing inside may end its own tag early.
  const data = JSON.stringify(project).replace(/</g, '\\u003c');
  const js = runtime.js.replace(/<\/(script)/gi, '<\\/$1');
  const css = runtime.css.replace(/<\/(style)/gi, '<\\/$1');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(project.name || 'Code Blocks app')}</title>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script type="application/json" id="app-project">${data}</script>
<script>${js}</script>
</body>
</html>
`;
}

/** What the app uses that needs a server, so won't work in a downloaded page. */
export function needsServer(project: Project): string[] {
  const types = project.graph.nodes.map((n) => n.type);
  return [
    ...(types.some((t) => t.startsWith('table.')) ? ['data tables'] : []),
    ...(types.some((t) => t.startsWith('server.')) ? ['server workflows and forms'] : []),
    ...(project.graph.nodes.some((n) => n.type.startsWith('web.') && n.config.viaServer) ? ['requests sent through the server'] : []),
  ];
}
