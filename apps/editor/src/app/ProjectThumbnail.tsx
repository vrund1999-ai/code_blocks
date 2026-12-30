// A small picture of an app's first screen, for the project gallery. It's a
// sketch drawn from the project alone: the real renderer only draws the open
// project, and pictures from the web aren't loaded here.

import { memo, type ReactNode } from 'react';
import { FONTS } from '../model/style';
import { CORNERS, fullTheme } from '../model/theme';
import type { Project, UIElement } from '../model/types';

/** Elements drawn at most: the rest of a long screen is below the fold anyway. */
const MOST = 30;

const text = (el: UIElement, key: string) => {
  const p = el.props[key];
  return p?.kind === 'static' && typeof p.value === 'string' ? p.value : '';
};

function sketch(el: UIElement, left: { n: number }): ReactNode {
  if (left.n-- <= 0 || (el.props.visible?.kind === 'static' && el.props.visible.value === false)) return null;
  const children = el.children.map((c) => sketch(c, left));
  const label = text(el, 'text') || text(el, 'label');
  const color = text(el, 'color') || undefined;
  const background = text(el, 'background') || undefined;
  switch (el.type) {
    case 'container':
    case 'list': {
      const direction = text(el, 'direction');
      return (
        <div key={el.id} className={`thumb-box ${direction === 'row' || direction === 'grid' ? 'row' : ''}`} style={{ background }}>
          {el.type === 'list' && !children.length ? [1, 2, 3].map((i) => <div key={i} className="thumb-line" />) : children}
        </div>
      );
    }
    case 'button':
      return (
        <div key={el.id} className="thumb-button" style={{ background, color }}>
          {label}
        </div>
      );
    case 'text':
    case 'link':
      return (
        <div key={el.id} className={`thumb-text ${text(el, 'size')} ${el.type}`} style={{ color }}>
          {label}
        </div>
      );
    case 'checkbox':
      return (
        <div key={el.id} className="thumb-text" style={{ color }}>
          ☐ {label}
        </div>
      );
    case 'divider':
      return <hr key={el.id} />;
    case 'spacer':
      return <div key={el.id} className="thumb-spacer" />;
    case 'image':
      return <div key={el.id} className="thumb-image" />;
    case 'icon':
      return (
        <div key={el.id} className="thumb-text" style={{ color }}>
          ★
        </div>
      );
    default:
      // Text boxes, dropdowns, number boxes, sliders and date pickers.
      return <div key={el.id} className="thumb-field" />;
  }
}

export const ProjectThumbnail = memo(function ProjectThumbnail({ project }: { project: Project }) {
  const theme = fullTheme(project.theme);
  return (
    <span
      className="thumb"
      aria-hidden="true"
      style={
        {
          background: theme.background,
          color: theme.text,
          fontFamily: FONTS[theme.font],
          '--thumb-accent': theme.accent,
          '--thumb-radius': `${CORNERS[theme.corners] / 2}px`,
        } as React.CSSProperties
      }
    >
      {sketch(project.screens[0].root, { n: MOST })}
    </span>
  );
});
