import { getNodeDef } from '@code-blocks/engine/registry';

/** Whether a block is a step of a run, so the app can pause before it. Value blocks aren't. */
export function canPauseAt(type: string): boolean {
  const def = getNodeDef(type);
  return Boolean(def && (def.event || def.execute || type === 'custom.define'));
}
