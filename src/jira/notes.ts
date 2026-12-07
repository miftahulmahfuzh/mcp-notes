/** The body of a ticket's link note: the key, the address on a line of its own, and the tag that finds them all. */
export function ticketNoteBody(key: string, summary: string, url: string): string {
  const title = summary.trim() === '' ? key : `${key}: ${summary.trim()}`;
  return `${title}\n${url}\n#jira`;
}

export interface TicketNoteDeps {
  store: {
    withoutNote(): Promise<Array<{ key: string; summary: string; nodeId: string }>>;
    setNote(key: string, noteId: string): Promise<void>;
  };
  notes: {
    create(input: { body: string }): Promise<{ id: string }>;
    linkSession(noteId: string, nodeId: string): Promise<unknown | null>;
  };
  log(line: string): void;
}

/**
 * Gives every ticket session's node a note with the ticket's address, linked to that node, once. A session's node
 * does not exist until its first hook call, a second or two after its window opens, so this cannot happen where the
 * session is opened: it is run after each watch pass, a few seconds after a start by hand, and whenever the
 * `/jira-sessions` list is read. A ticket whose node is not there yet is simply picked up by a later run.
 *
 * The note is written through the notes service like any other and carries no origin: notesd wrote it, not the
 * session, so the node lists it as "linked", not "made". One ticket failing does not stop the others.
 */
export async function linkTicketNotes(deps: TicketNoteDeps, baseUrl: string): Promise<string[]> {
  if (baseUrl === '') return [];
  const linked: string[] = [];
  for (const row of await deps.store.withoutNote()) {
    try {
      const note = await deps.notes.create({ body: ticketNoteBody(row.key, row.summary, `${baseUrl}/browse/${row.key}`) });
      // Recorded before the link: a crash between the two leaves an unlinked note, never a second note.
      await deps.store.setNote(row.key, note.id);
      await deps.notes.linkSession(note.id, row.nodeId);
      linked.push(row.key);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      deps.log(`[notesd] jira: could not link ${row.key}'s note to ${row.nodeId}: ${why}`);
    }
  }
  return linked;
}

/** One run at a time; a call made while one is running waits for that one and reports nothing of its own. */
export function singleFlight(run: () => Promise<string[]>): () => Promise<string[]> {
  let running: Promise<string[]> | null = null;
  return () => {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  };
}
