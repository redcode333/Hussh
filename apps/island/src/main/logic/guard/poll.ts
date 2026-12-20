/** How long to wait before looking again: less while a sensitive copy is held. */
export const pollMs = (held: boolean): number => (held ? 100 : 300);
