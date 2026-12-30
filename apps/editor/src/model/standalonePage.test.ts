import { describe, expect, it } from 'vitest';
import { makeProject } from './factory';
import { needsServer, standalonePage } from './standalonePage';

describe('a downloaded app', () => {
  it('holds the project and runtime, neither able to end its tag early', () => {
    const project = makeProject();
    project.name = 'A </title> & </script><b>';
    const html = standalonePage(project, { js: 'x="</script>"', css: 'a::after{content:"</style>"}' });
    expect(html).toContain('<title>A &lt;/title&gt; &amp; &lt;/script&gt;&lt;b&gt;</title>');
    expect(html).toContain('x="<\\/script>"');
    expect(html).toContain('content:"<\\/style>"');
    const data = /id="app-project">(.*?)<\/script>/s.exec(html)![1];
    expect(JSON.parse(data)).toEqual(project);
  });

  it('says what needs a server', () => {
    const project = makeProject();
    expect(needsServer(project)).toEqual([]);
    project.graph.nodes = [{ id: 'a', type: 'table.add', position: { x: 0, y: 0 }, config: {} }];
    expect(needsServer(project)).toEqual(['data tables']);
  });
});
