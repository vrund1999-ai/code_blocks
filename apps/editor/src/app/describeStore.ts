// Which of the "Describe your app" dialogs is open, so that places other than
// the Projects menu can open one, with the description already started.

import { create } from 'zustand';

export interface DescribeRequest {
  mode: 'new' | 'change';
  /** What the description box starts with. */
  text?: string;
}

export const useDescribeStore = create<{ request: DescribeRequest | null }>(() => ({ request: null }));

export const openDescribe = (mode: DescribeRequest['mode'], text?: string) => useDescribeStore.setState({ request: { mode, text } });

export const closeDescribe = () => useDescribeStore.setState({ request: null });
