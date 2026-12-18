import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
} from 'drizzle-orm/pg-core'

/**
 * The notes schema. Migration 0000 (drizzle/0000_init.sql, iterations 1-3) created `notes` and
 * `note_revisions`; migration 0001 (iteration 6, semantic search) adds the pgvector extension and
 * `note_embeddings`; migration 0002 (iteration 7, wall editing) adds `note_images` and copies every
 * legacy `notes.image_path` / `image_meta` image into it (hand-appended INSERT...SELECT, the same
 * SQL as src/images/legacy.ts `LEGACY_COPY_SQL`); migration 0003 (chat images) adds
 * `chat_images`, the images pasted into a chat; migration 0004 (note files) adds `note_files`:
 * non-image files attached to a note, stored under `files/<noteId>/<safeName>`, with
 * `extracted_text` / `extraction_status` ready for a later text extraction (v1 writes only
 * 'none'); migration 0005 (image similarity search) adds `note_image_embeddings`. Migration 0006
 * (chat history) adds `chat_threads`, `chat_messages`, `chat_message_revisions` and
 * `chat_message_attachments`: our own record of every wall chat turn and every captured Claude
 * Code `/n` exchange (src/chat/service.ts is the only writer).
 * Migration 0007 (project session graph) adds `cc_sessions`, `cc_session_embeddings`,
 * `cc_pending_spawns` and `app_settings`, and `chat_threads.project`; src/sessions/repo.ts is the
 * only writer of the three `cc_*` tables and of `app_settings`.
 * Migration 0009 (session note links) adds `note_session_links`; src/notes/sessionLinks.ts,
 * called only by NotesService, is its only writer.
 * Migration 0010 (node panel: summarize on demand, full prompts) adds
 * `cc_sessions.summary_requested_at`, `cc_sessions.prompts_version` and `cc_session_prompts`;
 * src/sessions/repo.ts is their only writer.
 * Migration 0011 (Seer Adversarial) adds `adversary_reviews`: one row per review attempt of the
 * reviewer (src/adversary/reviewsRepo.ts is its only writer), which is also the usage log and the
 * store of early "draft" verdicts that are never written to Seer.
 * Migration 0013 (session search context) adds commit subjects to the generated
 * `cc_sessions.search_tsv` (drop + re-add of the column; the GIN index is dropped and recreated by
 * hand-added statements, because drizzle-kit's drop/add does not re-emit it) and
 * `cc_session_embeddings.text_version`.
 * Migration 0014 (session replies) adds `cc_session_replies` (Claude's reply to each prompt of a
 * session, redacted), `cc_session_reply_embeddings` (one vector per reply, filled in the
 * background) and `cc_sessions.replies_version`; src/sessions/repo.ts is their only writer.
 * Migration 0017 (movies library) adds the eight `movie_*` tables: titles (TMDB data, never
 * deleted because files are gone), their companies, people, credits and episodes, the files seen
 * on each host (soft-deleted) and the play events (never deleted). src/movies/repo.ts
 * (`MoviesRepo`) is their only writer.
 * Migration 0020 (direct streaming) adds `stream_providers` (the provider registry, shared by both
 * machines, loaded from claude/streaming/direct/providers.seed.json at every start) and
 * `stream_provider_health` (one row per provider and host). src/directStream/repo.ts
 * (`DirectStreamRepo`) is their only writer.
 * Migration 0029 (stream cache) adds `stream_caches` (0030 its `auto` mark): one film or episode downloaded to one host's
 * disk (src/directStream/cache/). `DirectStreamRepo` is its only writer too; its files live only on
 * the host the row names.
 * Change a table here, then `npm run db:generate`; never edit an applied migration. drizzle-kit
 * does not emit `CREATE EXTENSION`, so 0001 carries a hand-prepended `CREATE EXTENSION IF NOT EXISTS vector`.
 */

/** `notes.image_meta`. Written by the image ingest (iteration 2). */
export interface ImageMeta {
  /** Lower-case hex sha256 of the original bytes. Unique among non-deleted notes. */
  sha256: string
  /** Sniffed from magic bytes, e.g. `image/jpeg`, `image/heic`. */
  mime: string
  width: number
  height: number
  /** Size of the original file in bytes. */
  bytes: number
  /** EXIF DateTimeOriginal as a UTC ISO-8601 string (`...Z`), or null. Indexed as text. */
  taken_at: string | null
  original_name: string | null
  /** `os.hostname()` of the machine that holds the file. */
  host: string | null
}

/** `notes.origin`: where a note was saved from. */
export interface NoteOrigin {
  cwd?: string
  repo?: string
  claude_session?: string
  /** Ingestion channel, e.g. `mcp`, `web`, `inbox`, `upload`. */
  source?: string
}

export const notes = pgTable(
  'notes',
  {
    /** `A-B32`, canonical upper-case form (see src/notes/ids.ts). */
    id: text('id').primaryKey(),
    body: text('body').notNull(),
    /** Parsed from `#hashtags` in `body` on every write (see src/notes/tags.ts). */
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    /**
     * Legacy (iterations 2-6, one image per note), read only by the reconcile
     * (src/images/legacy.ts); dropped in a later migration. Relative to the data dir:
     * `images/YYYY/MM/<id>.<ext>`. Images live in `note_images` since iteration 7.
     */
    imagePath: text('image_path'),
    /** Legacy, read only by the reconcile; dropped in a later migration. See `imagePath`. */
    imageMeta: jsonb('image_meta').$type<ImageMeta>(),
    origin: jsonb('origin').$type<NoteOrigin>(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Soft delete. Null means live. */
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('notes_tags_gin').using('gin', t.tags),
    index('notes_body_fts_gin').using('gin', sql`to_tsvector('simple', ${t.body})`),
    index('notes_created_at_idx').on(t.createdAt),
    index('notes_updated_at_idx').on(t.updatedAt),
    // Legacy, read only by the reconcile; dropped in a later migration (with the two columns).
    uniqueIndex('notes_image_sha256_live_uniq')
      .on(sql`(${t.imageMeta} ->> 'sha256')`)
      .where(sql`${t.imageMeta} is not null and ${t.deletedAt} is null`),
    // Legacy, read only by the reconcile; dropped in a later migration (with the two columns).
    index('notes_image_taken_at_idx').on(sql`(${t.imageMeta} ->> 'taken_at')`),
  ],
)

/**
 * One row per image (iteration 7, migration 0002). A note holds zero or more images, in attach
 * order (`position`, never renumbered). The first image of a note created with an image shares the
 * note's id (so `cache/<noteId>/`, `/full/<noteId>` and `/api/notes/<noteId>/<variant>` stay valid
 * for legacy images); later images get an id free in both `notes.id` and `note_images.id`
 * (src/notes/imageRepo.ts `imageIdTaken`).
 *
 * `deleted_at` is the image's own soft delete (removed from its note, shown in the bin). It is
 * independent of `notes.deleted_at`: the image of a deleted note keeps `deleted_at = null`. The
 * sha256 is unique among rows with `deleted_at is null` (dedupe per live image).
 */
export const noteImages = pgTable(
  'note_images',
  {
    /** Note-id format (`A-B32`). See the comment above. */
    id: text('id').primaryKey(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** Relative to the data dir: `images/YYYY/MM/<id>.<ext>`. */
    path: text('path').notNull(),
    /** Lower-case hex sha256 of the original bytes. */
    sha256: text('sha256').notNull(),
    mime: text('mime').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** Original size in bytes; the 200 MB upload cap fits int4. */
    bytes: integer('bytes').notNull(),
    /** EXIF DateTimeOriginal, or null. */
    takenAt: timestamp('taken_at', { withTimezone: true, mode: 'date' }),
    originalName: text('original_name'),
    /** `os.hostname()` of the machine that holds the file. */
    host: text('host'),
    /** Attach order within the note; never renumbered (remove + restore keeps it). */
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Removed from its note (in the bin). Null means part of the note. */
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    uniqueIndex('note_images_path_uniq').on(t.path),
    index('note_images_note_position_idx').on(t.noteId, t.position),
    uniqueIndex('note_images_sha256_live_uniq').on(t.sha256).where(sql`${t.deletedAt} is null`),
    index('note_images_taken_at_idx').on(t.takenAt),
  ],
)

/** `note_files.extraction_status`. v1 writes only 'none'; a later text extraction moves rows through the others. */
export const EXTRACTION_STATUSES = ['none', 'pending', 'done', 'failed', 'unsupported'] as const
export type ExtractionStatus = (typeof EXTRACTION_STATUSES)[number]

/**
 * One row per non-image file of a note (migration 0004). Mirrors `note_images`: the id is in the
 * note-id format and free in `notes`, `note_images` and `note_files` alike (src/notes/imageRepo.ts
 * `imageIdTaken`); `position` is attach order, never renumbered; `deleted_at` is the file's own
 * soft delete (removed from its note), independent of `notes.deleted_at`; sha256 is unique among
 * rows with `deleted_at is null`. Files that sniff as a supported image are stored as images,
 * never here. `path` is `files/<noteId>/<safeName>` (src/files/store.ts), so one folder holds
 * all of a note's files. `extracted_text` stays null and `extraction_status` 'none' until text
 * extraction exists.
 */
export const noteFiles = pgTable(
  'note_files',
  {
    /** Note-id format (`A-B32`). */
    id: text('id').primaryKey(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** Relative to the data dir: `files/<noteId>/<safeName>`. */
    path: text('path').notNull(),
    /** Lower-case hex sha256 of the bytes. */
    sha256: text('sha256').notNull(),
    /** Magic bytes first, then the extension, else application/octet-stream (src/files/mime.ts). */
    mime: text('mime').notNull(),
    /** Size in bytes; the 200 MB upload cap fits int4. */
    bytes: integer('bytes').notNull(),
    /** The name the user's file had (control characters removed). Shown in the UI and downloads. */
    originalName: text('original_name').notNull(),
    /** `os.hostname()` of the machine that holds the file. */
    host: text('host'),
    /** Attach order within the note; never renumbered (remove + restore keeps it). */
    position: integer('position').notNull(),
    /** Plain text pulled out of the file by a later extraction. Always null in v1. */
    extractedText: text('extracted_text'),
    extractionStatus: text('extraction_status').$type<ExtractionStatus>().notNull().default('none'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Removed from its note. Null means part of the note. */
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    uniqueIndex('note_files_path_uniq').on(t.path),
    index('note_files_note_position_idx').on(t.noteId, t.position),
    uniqueIndex('note_files_sha256_live_uniq').on(t.sha256).where(sql`${t.deletedAt} is null`),
    check('note_files_extraction_status_check', sql`extraction_status in ('none', 'pending', 'done', 'failed', 'unsupported')`),
  ],
)

export const noteRevisions = pgTable(
  'note_revisions',
  {
    /** Revision number used by the `revisions` / `revert` tools. */
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** The body as it was BEFORE the change that wrote this row. */
    body: text('body').notNull(),
    savedAt: timestamp('saved_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('note_revisions_note_saved_idx').on(t.noteId, t.savedAt.desc())],
)

/**
 * One row per note that has (or had) text to embed. Iteration 6 (semantic search), migration
 * 0001. A side table, not a column on `notes`, so `db.select().from(notes)` (every list, get and
 * search) never drags 1536 floats along, and the vector never enters `NoteRow`.
 *
 * The vector is *current* iff `embedding is not null`, `body_sha256` equals the note's current
 * body hash and `model` equals EMBEDDING_MODEL (src/embeddings/repo.ts `isCurrentEmbeddingSql`).
 * Deleted notes keep their row, so a restore needs no embedding call.
 */
export const noteEmbeddings = pgTable(
  'note_embeddings',
  {
    noteId: text('note_id')
      .primaryKey()
      .references(() => notes.id, { onDelete: 'cascade' }),
    /** Null while the latest attempt for `body_sha256` failed. Width = EMBEDDING_DIMENSIONS (unit test asserts it). */
    embedding: vector('embedding', { dimensions: 1536 }),
    /** Hex sha256 of the UTF-8 body this row refers to (embedded, or whose embedding failed). */
    bodySha256: text('body_sha256').notNull(),
    /** Model id the vector came from, e.g. `openai/text-embedding-3-small`. */
    model: text('model').notNull(),
    /** Consecutive failures for this `body_sha256` + `model`; 0 after a success. */
    attempts: integer('attempts').notNull().default(0),
    /** At most 500 chars, keys redacted (src/embeddings/state.ts `clampError`). */
    lastError: text('last_error'),
    /** Failures only: not retried before this time. */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    /** When `embedding` was written. Null on a failure row. */
    embeddedAt: timestamp('embedded_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('note_embeddings_embedding_hnsw_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('note_embeddings_next_attempt_idx').on(t.nextAttemptAt),
  ],
)

/**
 * One row per note image that has (or had) an image embedding. Image similarity search,
 * migration 0005. A side table like `note_embeddings`, so no image listing drags 1536 floats.
 * Model `google/gemini-embedding-2`, a vector space separate from `note_embeddings`.
 *
 * The vector is *current* iff `embedding is not null`, `image_sha256` equals the image's
 * `note_images.sha256` and `model` equals IMAGE_EMBEDDING_MODEL (src/embeddings/imageRepo.ts).
 * Removed images and images of deleted notes keep their row, so a restore needs no call.
 * Width = IMAGE_EMBEDDING_DIMENSIONS (a unit test asserts it).
 */
export const noteImageEmbeddings = pgTable(
  'note_image_embeddings',
  {
    imageId: text('image_id')
      .primaryKey()
      .references(() => noteImages.id, { onDelete: 'cascade' }),
    /** Null while the latest attempt for `image_sha256` failed. */
    embedding: vector('embedding', { dimensions: 1536 }),
    /** `note_images.sha256` of the bytes this row refers to (embedded, or whose embedding failed). */
    imageSha256: text('image_sha256').notNull(),
    /** Model id the vector came from, e.g. `google/gemini-embedding-2`. */
    model: text('model').notNull(),
    /** Consecutive failures for this `image_sha256` + `model`; 0 after a success. */
    attempts: integer('attempts').notNull().default(0),
    /** At most 500 chars, keys redacted (src/embeddings/state.ts `clampError`). */
    lastError: text('last_error'),
    /** Failures only: not retried before this time. */
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    /** When `embedding` was written. Null on a failure row. */
    embeddedAt: timestamp('embedded_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('note_image_embeddings_embedding_hnsw_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('note_image_embeddings_next_attempt_idx').on(t.nextAttemptAt),
  ],
)

/** Where a chat image came from: pasted into the wall's chat bar, or captured from a Claude Code `/n` exchange. */
export type ChatImageSource = 'wall' | 'claude_code'

/**
 * One row per image pasted into a chat (migration 0003). Not a note image: a query image never
 * shows on the wall and never joins `note_images`. Stored once per byte content (sha256 unique,
 * no soft delete), so the same screenshot pasted twice is one row. Ids have the `A-B32` shape but
 * live in their own space and are always written `upload:ID`; their derivatives go to
 * `cache/c_<id>/` (src/chat/images.ts `chatImageCacheId`) so they can never meet a note image's
 * `cache/<id>/`.
 */
export const chatImages = pgTable(
  'chat_images',
  {
    /** `A-B32`, unique within this table only. */
    id: text('id').primaryKey(),
    /** Relative to the data dir: `chat-images/YYYY/MM/<id>.<ext>`. */
    path: text('path').notNull(),
    /** Lower-case hex sha256 of the original bytes. Unique: an upload of known bytes returns the existing row. */
    sha256: text('sha256').notNull(),
    /** Sniffed from magic bytes. */
    mime: text('mime').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    /** Original size in bytes (the 50 MB chat cap fits int4). */
    bytes: integer('bytes').notNull(),
    originalName: text('original_name'),
    /** `os.hostname()` of the machine that first stored the file. */
    host: text('host'),
    source: text('source').$type<ChatImageSource>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chat_images_sha256_uniq').on(t.sha256),
    uniqueIndex('chat_images_path_uniq').on(t.path),
    index('chat_images_created_at_idx').on(t.createdAt),
    check('chat_images_source_check', sql`${t.source} in ('wall', 'claude_code')`),
  ],
)

/** Where a chat thread came from: the wall's chat bar, or a captured Claude Code `/n` exchange (phase 8). */
export const CHAT_SOURCES = ['wall', 'claude_code'] as const
export type ChatSource = (typeof CHAT_SOURCES)[number]

export const CHAT_ROLES = ['user', 'assistant'] as const
export type ChatRole = (typeof CHAT_ROLES)[number]

/** `chat_image`: a chat_images row (phase 3); `note_image`: a note_images row; `note_file`: a note_files row (phase 4). */
export const CHAT_ATTACHMENT_KINDS = ['chat_image', 'note_file', 'note_image'] as const
export type ChatAttachmentKind = (typeof CHAT_ATTACHMENT_KINDS)[number]

/**
 * One conversation (migration 0006). Wall threads hold many turns; a captured Claude Code exchange
 * is one single-turn thread whose `external_key` (`<claude_session>:<user entry uuid>`) makes the
 * capture idempotent. Ids are random UUIDs; they never reach the model.
 */
export const chatThreads = pgTable(
  'chat_threads',
  {
    id: text('id').primaryKey(),
    source: text('source').$type<ChatSource>().notNull(),
    /** The brain of the latest answer (`claude`, `glm`, ...), or null before any answer. */
    brain: text('brain'),
    /** Idempotency key for captured exchanges (phase 8). Null for wall threads. */
    externalKey: text('external_key'),
    /**
     * Repo key (`cc_sessions.repo`, e.g. `mcp-notes`) of the project page the thread was started
     * from (migration 0007). Null for wall and captured threads.
     */
    project: text('project'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Bumped (never lowered) by every message written to the thread. */
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('chat_threads_external_key_uniq').on(t.externalKey),
    index('chat_threads_updated_at_idx').on(t.updatedAt),
    index('chat_threads_project_updated_idx').on(t.project, t.updatedAt),
    check('chat_threads_source_check', sql`${t.source} in ('wall', 'claude_code')`),
  ],
)

/**
 * One chat bubble. `id` is 4 characters from [0-9A-Z] (src/chat/ids.ts), shown to the model as
 * `[msg:K7F2]`. `seq` breaks ties in `created_at` so the timeline order is total and stable.
 * `text` is the current text; an edit (user rows only) keeps the old text in
 * `chat_message_revisions`. `deleted_at` is a soft delete: deleted rows leave the model context and
 * the default timeline, and restore brings them back. `reply_to` names the bubble this one replies
 * to, possibly in another thread; it becomes null if that row is ever removed for good.
 */
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'cascade' }),
    role: text('role').$type<ChatRole>().notNull(),
    text: text('text').notNull(),
    /** Copied from the thread at insert, so the timeline needs no join. */
    source: text('source').$type<ChatSource>().notNull(),
    /** Assistant rows: the brain that answered. Null for user rows. */
    brain: text('brain'),
    replyTo: text('reply_to').references((): AnyPgColumn => chatMessages.id, { onDelete: 'set null' }),
    seq: bigserial('seq', { mode: 'number' }).notNull(),
    /** UTC. Always written by ChatService from its clock (or the captured transcript's timestamp). */
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    editedAt: timestamp('edited_at', { withTimezone: true, mode: 'date' }),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('chat_messages_timeline_idx').on(t.createdAt, t.seq),
    index('chat_messages_thread_idx').on(t.threadId, t.createdAt, t.seq),
    index('chat_messages_reply_to_idx').on(t.replyTo),
    uniqueIndex('chat_messages_seq_uniq').on(t.seq),
    check('chat_messages_role_check', sql`${t.role} in ('user', 'assistant')`),
    check('chat_messages_source_check', sql`${t.source} in ('wall', 'claude_code')`),
  ],
)

/** The text of a chat message BEFORE an edit replaced it. */
export const chatMessageRevisions = pgTable(
  'chat_message_revisions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    messageId: text('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    savedAt: timestamp('saved_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('chat_message_revisions_message_saved_idx').on(t.messageId, t.savedAt.desc())],
)

/**
 * What a chat message carries, in order. `ref_id` names a row of the table `kind` points at; it is
 * not a foreign key because the kinds live in different tables.
 */
export const chatMessageAttachments = pgTable(
  'chat_message_attachments',
  {
    messageId: text('message_id')
      .notNull()
      .references(() => chatMessages.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    kind: text('kind').$type<ChatAttachmentKind>().notNull(),
    refId: text('ref_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.messageId, t.position] }),
    index('chat_message_attachments_ref_idx').on(t.kind, t.refId),
    check('chat_message_attachments_kind_check', sql`${t.kind} in ('chat_image', 'note_file', 'note_image')`),
  ],
)

/**
 * How a session's parent link was learned, best first. src/sessions/types.ts PARENT_LINK_RANK
 * ranks them (fork 4 > env 3 > hook 2 > heuristic 1) and src/sessions/repo.ts enforces the order.
 * `fork`: Claude Code's own fork record (a background job's state.json, or the copied transcript
 * prefix) names the parent, so nothing else may replace it.
 */
export const PARENT_LINK_SOURCES = ['fork', 'env', 'hook', 'heuristic'] as const
export type ParentLinkSource = (typeof PARENT_LINK_SOURCES)[number]

/**
 * How a fork's parent and cut were found (`cc_sessions.fork_detected_by`, migration 0015).
 * `job`: the background job's `<claudeHome>/jobs/<short>/state.json` named the parent and a
 * copied-uuid set gave the cut. `uuid`: no job state; the parent shares the fork's head uuid and
 * the longest copied prefix. `time`: the job named the parent but only its `forkBoundaryAt` was
 * readable for the cut.
 */
export const FORK_DETECTED_BY = ['job', 'uuid', 'time'] as const
export type ForkDetectedBy = (typeof FORK_DETECTED_BY)[number]

/** One human prompt of a Claude Code session (`cc_sessions.prompts`). `at` is the record's ISO timestamp. */
export interface SessionPrompt {
  text: string
  at: string | null
}

/** One commit a session made (`cc_sessions.commits`). */
export interface SessionCommit {
  sha: string
  subject: string
  at: string | null
}

/** Token totals of one model within a session (`cc_sessions.models[<model>]`). */
export interface ModelUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

/** Postgres `tsvector`; only ever written by a generated column, never selected by the app. */
const tsvector = customType<{ data: string }>({
  dataType() {
    return 'tsvector'
  },
})

/**
 * One row per Claude Code session (migration 0007), keyed by Claude Code's session UUID. Written
 * only by src/sessions/repo.ts: the transcript ingester fills most columns, the SessionStart hook
 * fills `name`/`tmux`/parent early, the summarizer fills `summary*`, the node panel's Summarize
 * button sets `summary_requested_at` (migration 0010). `node_id` (`A0-3G`, see
 * src/sessions/ids.ts) is assigned on first insert and never changes. `host` is the machine that
 * holds the transcript (`os.hostname()`); transcript reads and resume work only there.
 * `parent_session_id` has no foreign key: the parent may not be ingested yet.
 * `transcript_offset` is the byte offset just after the last complete JSONL line consumed.
 */
export const ccSessions = pgTable(
  'cc_sessions',
  {
    sessionId: text('session_id').primaryKey(),
    nodeId: text('node_id').notNull(),
    host: text('host').notNull(),
    /** Resolved repo key, e.g. `mcp-notes` (worktree sessions map to their repo). */
    repo: text('repo'),
    cwd: text('cwd'),
    branch: text('branch'),
    /** `agent-name` record or the hook-reported name, e.g. `impl-project-session-graph-p3`. */
    name: text('name'),
    customTitle: text('custom_title'),
    aiTitle: text('ai_title'),
    firstPrompt: text('first_prompt'),
    lastPrompt: text('last_prompt'),
    /** `cli` for terminal sessions; `sdk-ts` / `sdk-cli` are never ingested. */
    entrypoint: text('entrypoint'),
    version: text('version'),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true, mode: 'date' }),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    cacheReadTokens: bigint('cache_read_tokens', { mode: 'number' }).notNull().default(0),
    cacheWriteTokens: bigint('cache_write_tokens', { mode: 'number' }).notNull().default(0),
    /** Latest `cost-state.totalCostUSD` seen (an absolute total, not a sum of deltas). */
    costUsd: numeric('cost_usd', { mode: 'number' }),
    models: jsonb('models').$type<Record<string, ModelUsage>>().notNull().default(sql`'{}'::jsonb`),
    parentSessionId: text('parent_session_id'),
    parentLinkSource: text('parent_link_source').$type<ParentLinkSource>(),
    /** tmux target reported by the live registry / SessionStart hook, e.g. `note:@0.%7`. */
    tmux: text('tmux'),
    transcriptPath: text('transcript_path'),
    transcriptOffset: bigint('transcript_offset', { mode: 'number' }).notNull().default(0),
    transcriptSize: bigint('transcript_size', { mode: 'number' }),
    /**
     * uuid of the transcript's first record that carries one (migration 0015). A fork's transcript
     * begins with a copy of its parent's records, so it shares this value with its parent: the
     * cheap key fork detection looks candidates up by (`cc_sessions_host_head_uuid_idx`).
     */
    headUuid: text('head_uuid'),
    /**
     * Fork metadata (migration 0015, src/sessions/types.ts ForkInfo); all null for a session that
     * is not a fork, and cc_sessions_fork_info_check keeps `fork_detected_by`, `fork_cut_offset`
     * and `fork_prompt_count` together. `fork_cut_offset`: byte offset of the fork's first own
     * record that has a uuid; every reader skips uuid records before it and always reads records
     * without one. `forked_at`: the fork point's time. `fork_prompt_count`: human prompts among the
     * copied records ("after prompt N" of the parent).
     */
    forkCutOffset: bigint('fork_cut_offset', { mode: 'number' }),
    forkedAt: timestamp('forked_at', { withTimezone: true, mode: 'date' }),
    forkPromptCount: integer('fork_prompt_count'),
    forkDetectedBy: text('fork_detected_by').$type<ForkDetectedBy>(),
    /**
     * Context occupancy (migration 0016): input + cache read + cache write + output tokens of the
     * latest main-chain assistant message with usage, its `message.model` and its record time.
     * Sidechain records and subagent transcripts never feed these; a fork's copied records do,
     * until the fork's own first message replaces them. Null: no such message yet (readers show
     * "unknown", never 0%). The window is never stored: src/sessions/contextWindow.ts infers it at
     * read time from `context_model`, `context_peak_tokens` and `context_long_beta`.
     */
    contextTokens: bigint('context_tokens', { mode: 'number' }),
    contextModel: text('context_model'),
    contextAt: timestamp('context_at', { withTimezone: true, mode: 'date' }),
    /** Largest context any main-chain assistant message of the session reported (a fork's copied ones included). */
    contextPeakTokens: bigint('context_peak_tokens', { mode: 'number' }),
    /** Context of the session's first own main-chain assistant message: its start-up cost (system prompt, tools, CLAUDE.md, memory). */
    contextFirstTokens: bigint('context_first_tokens', { mode: 'number' }),
    /** A main-thread `api-request` record of the session listed a `context-1m-*` beta: it ran on the 1M window. */
    contextLongBeta: boolean('context_long_beta').notNull().default(false),
    /**
     * Human prompts, oldest first: the excerpt list, capped and redacted (src/sessions/types.ts
     * MAX_PROMPTS / MAX_PROMPT_CHARS). The full list is `cc_session_prompts`.
     */
    prompts: jsonb('prompts').$type<SessionPrompt[]>().notNull().default(sql`'[]'::jsonb`),
    commits: jsonb('commits').$type<SessionCommit[]>().notNull().default(sql`'[]'::jsonb`),
    filesEdited: jsonb('files_edited').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    planDocs: jsonb('plan_docs').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    finalMessage: text('final_message'),
    summary: text('summary'),
    /** Opaque hash of the summarizer input the summary came from (Phase 6 decides what it hashes). */
    summarySha: text('summary_sha'),
    summarizedAt: timestamp('summarized_at', { withTimezone: true, mode: 'date' }),
    /**
     * When someone asked for a summary of this session (the node panel's Summarize button,
     * migration 0010). Set once and kept on repeat requests; cleared when a summary is stored
     * (`SessionsRepo.setSummary`) or the request is dropped (`clearSummaryRequest`). Only the
     * owning host's summary worker serves it.
     */
    summaryRequestedAt: timestamp('summary_requested_at', { withTimezone: true, mode: 'date' }),
    /**
     * Which prompt storage this row's prompts follow (migration 0010). 0 = legacy: `prompts`
     * holds truncated, unredacted excerpts and `cc_session_prompts` is empty. Higher versions are
     * defined by src/sessions/types.ts; the owning host's backfill raises it once.
     */
    promptsVersion: integer('prompts_version').notNull().default(0),
    /**
     * Whether `cc_session_replies` was written by a read of the whole transcript (migration 0014).
     * 0 = ingested before replies were stored. src/sessions/types.ts REPLIES_VERSION; the owning
     * host's prompts backfill raises it once while the transcript is still on disk.
     */
    repliesVersion: integer('replies_version').notNull().default(0),
    /**
     * Full text (`simple`) over ids, names, titles, prompts, summary and commit subjects
     * (`commits[*].subject`, migration 0013; not the shas). Never selected by the app.
     */
    searchTsv: tsvector('search_tsv').generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce("node_id", '') || ' ' || coalesce("repo", '') || ' ' || coalesce("name", '') || ' ' || coalesce("custom_title", '') || ' ' || coalesce("ai_title", '') || ' ' || coalesce("first_prompt", '') || ' ' || coalesce("last_prompt", '') || ' ' || coalesce(jsonb_path_query_array("prompts", '$[*].text')::text, '') || ' ' || coalesce("summary", '') || ' ' || coalesce(jsonb_path_query_array("commits", '$[*].subject')::text, ''))`,
    ),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('cc_sessions_node_id_uniq').on(t.nodeId),
    index('cc_sessions_repo_started_idx').on(t.repo, t.startedAt.desc()),
    index('cc_sessions_parent_idx').on(t.parentSessionId),
    index('cc_sessions_host_idx').on(t.host),
    index('cc_sessions_host_head_uuid_idx').on(t.host, t.headUuid),
    index('cc_sessions_name_idx').on(t.name),
    index('cc_sessions_last_active_idx').on(t.lastActiveAt),
    index('cc_sessions_search_gin').using('gin', t.searchTsv),
    check('cc_sessions_node_id_check', sql`${t.nodeId} ~ '^[0-9A-Z]{2}-[0-9A-Z]{2}$'`),
    check('cc_sessions_parent_link_source_check', sql`${t.parentLinkSource} in ('fork', 'env', 'hook', 'heuristic')`),
    check('cc_sessions_parent_pair_check', sql`(${t.parentSessionId} is null) = (${t.parentLinkSource} is null)`),
    check('cc_sessions_fork_detected_by_check', sql`${t.forkDetectedBy} in ('job', 'uuid', 'time')`),
    check(
      'cc_sessions_fork_info_check',
      sql`(${t.forkDetectedBy} is null) = (${t.forkCutOffset} is null) and (${t.forkDetectedBy} is null) = (${t.forkPromptCount} is null)`,
    ),
  ],
)

/**
 * One row per subagent transcript (`<claudeHome>/projects/<dir>/<session uuid>/subagents/agent-<id>.jsonl`,
 * migration 0008): what the Agent tool's subagents of a session used and committed. Written only by
 * src/sessions/repo.ts, in the same transaction that folds the change into the parent `cc_sessions`
 * row, whose token, model and commit columns are the session's totals including its subagents.
 * `transcript_offset` is this file's own resume point (same rules as `cc_sessions`).
 */
export const ccSubagentTranscripts = pgTable(
  'cc_subagent_transcripts',
  {
    transcriptPath: text('transcript_path').primaryKey(),
    /** The parent session (the folder the file sits in). No foreign key, like parent_session_id. */
    sessionId: text('session_id').notNull(),
    /** `agent-<id>` without the prefix. */
    agentId: text('agent_id').notNull(),
    host: text('host').notNull(),
    transcriptOffset: bigint('transcript_offset', { mode: 'number' }).notNull().default(0),
    transcriptSize: bigint('transcript_size', { mode: 'number' }),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull().default(0),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull().default(0),
    cacheReadTokens: bigint('cache_read_tokens', { mode: 'number' }).notNull().default(0),
    cacheWriteTokens: bigint('cache_write_tokens', { mode: 'number' }).notNull().default(0),
    models: jsonb('models').$type<Record<string, ModelUsage>>().notNull().default(sql`'{}'::jsonb`),
    commits: jsonb('commits').$type<SessionCommit[]>().notNull().default(sql`'[]'::jsonb`),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [index('cc_subagent_transcripts_session_idx').on(t.sessionId), index('cc_subagent_transcripts_host_idx').on(t.host)],
)

/**
 * Every typed prompt of a session in full, redacted (migration 0010), one row per prompt in
 * transcript order (`seq` from 1, no gaps). `cc_sessions.prompts` stays the bounded excerpt list that
 * feeds full text, the summarizer and the embed text; this table is read only where the full
 * list is shown, never by the graph or the summary worker. `text` is stored only after
 * src/sessions/redact.ts `redactSecrets`; `truncated` marks a prompt cut at the sanity ceiling.
 * Written only by src/sessions/repo.ts. Removing the session drops its prompts.
 */
export const ccSessionPrompts = pgTable(
  'cc_session_prompts',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => ccSessions.sessionId, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }),
    text: text('text').notNull(),
    truncated: boolean('truncated').notNull().default(false),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.seq] })],
)

/**
 * One pasted image carried by a prompt (migration 0012): links a `cc_session_prompts` row to a
 * `chat_images` row (`source: 'claude_code'`), so an image pasted into a Claude Code session gets
 * the same stable id a wall-chat image has, shows as a thumbnail in the Projects page's Prompts
 * view, and can be named later from wall chat or another session. Written only by
 * src/sessions/repo.ts, alongside the prompt row. A prompt rewritten by a from-byte-0 replace
 * (`replacePrompts`) drops and relinks its images the same way its text is rewritten; re-pasting the
 * same bytes is a no-op (`chat_images` dedupes by sha256).
 */
export const ccSessionPromptImages = pgTable(
  'cc_session_prompt_images',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => ccSessions.sessionId, { onDelete: 'cascade' }),
    promptSeq: integer('prompt_seq').notNull(),
    /** Position of the image among its prompt's content blocks, 0-based. */
    position: integer('position').notNull(),
    imageId: text('image_id')
      .notNull()
      .references(() => chatImages.id, { onDelete: 'cascade' }),
    /** The `[Image #N]` Claude Code assigned, or the 1-based position when absent. */
    pasteId: integer('paste_id'),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.promptSeq, t.position] }),
    foreignKey({ columns: [t.sessionId, t.promptSeq], foreignColumns: [ccSessionPrompts.sessionId, ccSessionPrompts.seq] }).onDelete('cascade'),
    index('cc_session_prompt_images_image_idx').on(t.imageId),
  ],
)

/**
 * Claude's reply to each prompt of a session (migration 0014): the assistant text after the last
 * tool call of the turn the prompt started, i.e. what Claude said back to the user. Narration
 * between tool calls and subagent (sidechain) text are never stored. `seq` is the
 * `cc_session_prompts.seq` of the prompt it answers; a prompt whose turn ended in a tool call has
 * no row. `text` is stored only after src/sessions/redact.ts `redactSecrets` and is cut at
 * MAX_REPLY_STORE_CHARS (`truncated`). There is deliberately no foreign key to
 * `cc_session_prompts`: a from-byte-0 replace deletes and reinserts every prompt row, and a cascade
 * from it would drop every reply and its vector each time. Written only by src/sessions/repo.ts, in
 * the same transaction as the prompts. Removing the session drops its replies.
 */
export const ccSessionReplies = pgTable(
  'cc_session_replies',
  {
    sessionId: text('session_id')
      .notNull()
      .references(() => ccSessions.sessionId, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    at: timestamp('at', { withTimezone: true, mode: 'date' }),
    text: text('text').notNull(),
    truncated: boolean('truncated').notNull().default(false),
    /** Full text (`simple`) over the reply. Never selected by the app. */
    searchTsv: tsvector('search_tsv').generatedAlwaysAs(sql`to_tsvector('simple', "text")`),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.seq] }), index('cc_session_replies_search_gin').using('gin', t.searchTsv)],
)

/**
 * One vector per reply (migration 0014), mirroring `cc_session_embeddings`: current iff
 * `embedding is not null`, `sha` equals the sha256 of the reply's current `text`, and `model`
 * equals the embedder's model. A reply whose text changes keeps its row (stale by sha) until the
 * background worker re-embeds it; deleting the reply drops the vector. Width =
 * EMBEDDING_DIMENSIONS (a unit test asserts it).
 */
export const ccSessionReplyEmbeddings = pgTable(
  'cc_session_reply_embeddings',
  {
    sessionId: text('session_id').notNull(),
    seq: integer('seq').notNull(),
    /** Null while the latest attempt for `sha` failed. */
    embedding: vector('embedding', { dimensions: 1536 }),
    sha: text('sha').notNull(),
    model: text('model').notNull(),
    attempts: integer('attempts').notNull().default(0),
    /** At most 500 chars, keys redacted (src/embeddings/state.ts `clampError`). */
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    embeddedAt: timestamp('embedded_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.seq] }),
    foreignKey({
      name: 'cc_session_reply_embeddings_reply_fk',
      columns: [t.sessionId, t.seq],
      foreignColumns: [ccSessionReplies.sessionId, ccSessionReplies.seq],
    }).onDelete('cascade'),
    index('cc_session_reply_embeddings_embedding_hnsw_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('cc_session_reply_embeddings_next_attempt_idx').on(t.nextAttemptAt),
  ],
)

/**
 * An explicit link from an existing note to a Claude Code session (migration 0009), made with the
 * `link_note` MCP tool. Session detail lists the notes made in a session (`notes.origin
 * ->> 'claude_session'`) together with the notes linked here; a link never rewrites the note's
 * origin. Written only by src/notes/sessionLinks.ts through NotesService. Purging a note or
 * removing a session drops its links.
 */
export const noteSessionLinks = pgTable(
  'note_session_links',
  {
    noteId: text('note_id')
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => ccSessions.sessionId, { onDelete: 'cascade' }),
    linkedAt: timestamp('linked_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.noteId, t.sessionId] }), index('note_session_links_session_idx').on(t.sessionId)],
)

/**
 * One row per session that has (or had) a summary to embed (migration 0007). Mirrors
 * `note_embeddings`: the vector is current iff `embedding is not null`, `sha` equals the hash of
 * the session's current embed text (src/sessions/summarize.ts `buildEmbedText` / `embedTextSha`),
 * `model` equals EMBEDDING_MODEL and `text_version` equals `SESSION_EMBED_TEXT_VERSION` (migration
 * 0013; rows from before it are 0, and the summary worker rebuilds them once).
 * Width = EMBEDDING_DIMENSIONS (a unit test asserts it).
 */
export const ccSessionEmbeddings = pgTable(
  'cc_session_embeddings',
  {
    sessionId: text('session_id')
      .primaryKey()
      .references(() => ccSessions.sessionId, { onDelete: 'cascade' }),
    /** Null while the latest attempt for `sha` failed. */
    embedding: vector('embedding', { dimensions: 1536 }),
    sha: text('sha').notNull(),
    model: text('model').notNull(),
    /** Layout version of the embed text the vector came from (src/sessions/summarize.ts SESSION_EMBED_TEXT_VERSION). */
    textVersion: integer('text_version').notNull().default(0),
    attempts: integer('attempts').notNull().default(0),
    /** At most 500 chars, keys redacted (src/embeddings/state.ts `clampError`). */
    lastError: text('last_error'),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    embeddedAt: timestamp('embedded_at', { withTimezone: true, mode: 'date' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('cc_session_embeddings_embedding_hnsw_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
    index('cc_session_embeddings_next_attempt_idx').on(t.nextAttemptAt),
  ],
)

/**
 * A `claude` launch inside tmux seen by the Bash PreToolUse hook (migration 0007): the parent is
 * the session that ran the command. The child's SessionStart claims it within
 * PENDING_SPAWN_WINDOW_MS by host + cwd (+ name). `cwd` is stored without trailing slashes.
 */
export const ccPendingSpawns = pgTable(
  'cc_pending_spawns',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    parentSessionId: text('parent_session_id').notNull(),
    cwd: text('cwd').notNull(),
    name: text('name'),
    host: text('host').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Session id of the child that claimed this spawn. */
    claimedBy: text('claimed_by'),
    claimedAt: timestamp('claimed_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('cc_pending_spawns_open_idx').on(t.host, t.cwd, t.createdAt).where(sql`${t.claimedBy} is null`),
    index('cc_pending_spawns_created_idx').on(t.createdAt),
  ],
)

/**
 * Small key/value settings (migration 0007), e.g. `projects.selected`
 * (src/sessions/types.ts SELECTED_PROJECT_KEY). Written only through src/sessions/repo.ts.
 */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').$type<unknown>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
})

/** One source a Seer Adversarial verdict cites: a page the reviewer opened with its fetch_url tool. */
export interface AdversarySource {
  url: string
  title: string | null
  publisher: string | null
  /** ISO 8601 when the page said when it was published, else null. */
  published_at: string | null
  /** ISO 8601, when the reviewer fetched it (before the session opened). */
  fetched_at: string
}

/** `adversary_reviews.verdict`: what one review concluded. */
export interface AdversaryStoredVerdict {
  verdict: 'agree' | 'object' | 'unsure'
  /** Plain words, 1..600 characters. */
  reason: string
  sources: AdversarySource[]
  /** The method brief's id@version, `<object_name>@<8 hex>`. */
  lens: string
  /** adversary_verdicts.id in Seer's DB once written; null for a draft (and a failed write). */
  seer_verdict_id: number | null
  /** True when an agree/object that cited no fetched page was turned into unsure. */
  downgraded: boolean
  /**
   * True on the row of a `/redo` (`AdversaryService.redoSubmit`): the verdict came from a Claude
   * Code session, which spent none of the reviewer's budget, so the row is never counted against
   * the daily cap. Absent on every other row. Kept in this jsonb so no migration is needed.
   */
  redo?: true
}

/**
 * One row per Seer Adversarial review attempt (migration 0011), from either machine. stage
 * 'draft' is an early look at a book's next rebalance (from Seer's book_previews), kept here only;
 * stage 'final' is a review of a real decision, written to Seer's adversary_verdicts when it
 * succeeds. status 'late' means the Seer verdict was decided after the session opened (the engine
 * ignores it); 'skipped_budget' means the daily cap was reached. Deep reviews counted against the
 * cap: status ok/failed/late with reused_from null and no `verdict.redo` mark (a `/redo` ran on a
 * Claude Code session, not the reviewer). Written only through src/adversary/reviewsRepo.ts.
 */
export const adversaryReviews = pgTable(
  'adversary_reviews',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    strategyId: text('strategy_id').notNull(),
    sessionDate: date('session_date', { mode: 'string' }).notNull(),
    symbol: text('symbol').notNull(),
    stage: text('stage').notNull(),
    status: text('status').notNull(),
    verdict: jsonb('verdict').$type<AdversaryStoredVerdict>(),
    promptVersion: text('prompt_version').notNull(),
    gatherModel: text('gather_model'),
    verdictModel: text('verdict_model'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    costUsd: doublePrecision('cost_usd').notNull().default(0),
    turns: integer('turns').notNull().default(0),
    error: text('error'),
    host: text('host').notNull(),
    /** The draft row whose verdict this final row reused (no tokens spent). */
    reusedFrom: bigint('reused_from', { mode: 'number' }).references((): AnyPgColumn => adversaryReviews.id),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    check('adversary_reviews_stage_check', sql`${t.stage} in ('draft', 'final')`),
    check('adversary_reviews_status_check', sql`${t.status} in ('ok', 'failed', 'skipped_budget', 'late')`),
    index('adversary_reviews_started_idx').on(t.startedAt),
    index('adversary_reviews_key_idx').on(t.strategyId, t.sessionDate, t.symbol, t.startedAt),
  ],
)

/** The closed sets of the movie tables. The CHECK constraints below enforce the same lists. */
export const MOVIE_TITLE_KINDS = ['movie', 'tv'] as const
export type MovieTitleKind = (typeof MOVIE_TITLE_KINDS)[number]
export const MOVIE_FILE_STATUSES = ['matched', 'unmatched', 'pending'] as const
export type MovieFileStatus = (typeof MOVIE_FILE_STATUSES)[number]
/** Why a file is not (yet) in the library. Not a CHECK: a new reason needs no migration. */
export const MOVIE_FILE_REASONS = ['too_short', 'no_match', 'low_confidence', 'tmdb_error', 'no_tmdb_credentials', 'probe_failed'] as const
export type MovieFileReason = (typeof MOVIE_FILE_REASONS)[number]
export const MOVIE_FILE_SOURCES = ['scan', 'vlc_recents'] as const
export type MovieFileSource = (typeof MOVIE_FILE_SOURCES)[number]
export const MOVIE_PLAY_SOURCES = ['live', 'vlc_recents', 'stream'] as const
export type MoviePlaySource = (typeof MOVIE_PLAY_SOURCES)[number]
export const MOVIE_CREDIT_ROLES = ['cast', 'director', 'writer', 'producer', 'creator'] as const
export type MovieCreditRole = (typeof MOVIE_CREDIT_ROLES)[number]

/** `movie_files.parsed`: what the filename parser read from a file's path (src/movies/parse.ts). */
export interface MovieParsedName {
  title: string
  year: number | null
  season: number | null
  episode: number | null
  absoluteEpisode: number | null
  kindHint: 'movie' | 'tv' | null
}

/**
 * One row per TMDB movie or series (migration 0017). `id` is `movie-<tmdb id>` or `tv-<tmdb id>`
 * (a CHECK ties it to `kind` and `tmdb_id`, so no other id can be stored). TMDB columns are
 * rewritten on every metadata fetch; `watched_at` (manual flag), `rating` and `review_note_id`
 * are the owner's and survive a refetch. A title is never deleted because its files are gone:
 * `movie_files.title_id` has no cascade, so deleting a title with files fails.
 */
export const movieTitles = pgTable(
  'movie_titles',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    title: text('title').notNull(),
    originalTitle: text('original_title').notNull(),
    /** TMDB's `original_language` ("ko"); null: not asked yet. Direct streaming plays this audio, never a dub. */
    originalLanguage: text('original_language'),
    /**
     * The audio language the owner set for the title ("en"), for a title whose spoken language is not TMDB's original
     * language (a French production shot in English). When set, direct streaming plays this audio instead; null: TMDB's.
     */
    audioLanguage: text('audio_language'),
    year: integer('year'),
    releaseDate: date('release_date', { mode: 'string' }),
    overview: text('overview').notNull().default(''),
    /** TMDB image path (`/abc.jpg`); the URL is built from TMDB_IMAGE_BASE at read time. */
    posterPath: text('poster_path'),
    backdropPath: text('backdrop_path'),
    /** YouTube video id of the title's trailer as TMDB lists it; null when it lists none. */
    trailerKey: text('trailer_key'),
    /** Season number -> YouTube video id of that season's trailer (a series; seasons without one are absent). */
    seasonTrailers: jsonb('season_trailers').$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    /** When TMDB was last asked for the trailers; null: not asked yet (a title stored before trailers existed). */
    trailersCheckedAt: timestamp('trailers_checked_at', { withTimezone: true, mode: 'date' }),
    runtimeMin: integer('runtime_min'),
    genres: jsonb('genres').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    seasonCount: integer('season_count'),
    episodeCount: integer('episode_count'),
    /** The owner's manual "watched" flag for the whole title. */
    watchedAt: timestamp('watched_at', { withTimezone: true, mode: 'date' }),
    /**
     * The owner's "not interested" mark: the title leaves the Stream side's grid (it shows only
     * under that side's "not interested" filter).
     */
    notInterestedAt: timestamp('not_interested_at', { withTimezone: true, mode: 'date' }),
    /**
     * The owner's "interested" mark, a watch list: the Stream side shows the title under its
     * "interested" filter, verified source or not, until it is finished. Never set together with
     * "not interested" (MoviesRepo.setTitleUser clears the other).
     */
    interestedAt: timestamp('interested_at', { withTimezone: true, mode: 'date' }),
    /** 0..5 stars. */
    rating: smallint('rating'),
    /**
     * The review, a normal note (written through NotesService). No foreign key: the movie tables may
     * live in another database than the notes (MOVIES_DATABASE_URL); a purged note reads as no review.
     */
    reviewNoteId: text('review_note_id'),
    /**
     * Other names the owner calls this title, normalized (src/directStream/match.ts normalizeName).
     * The direct-stream lookup matches them like the title's own name. Never rewritten from TMDB.
     */
    aliases: text('aliases').array().notNull().default(sql`'{}'::text[]`),
    metadataFetchedAt: timestamp('metadata_fetched_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Full text (`simple`) over title, original title and synopsis. Never selected by the app. */
    searchTsv: tsvector('search_tsv').generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce("title", '') || ' ' || coalesce("original_title", '') || ' ' || coalesce("overview", ''))`,
    ),
  },
  (t) => [
    uniqueIndex('movie_titles_kind_tmdb_uniq').on(t.kind, t.tmdbId),
    index('movie_titles_search_gin').using('gin', t.searchTsv),
    check('movie_titles_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check('movie_titles_tmdb_id_check', sql`${t.tmdbId} > 0`),
    check('movie_titles_id_check', sql`${t.id} = ${t.kind} || '-' || ${t.tmdbId}::text`),
    check('movie_titles_rating_check', sql`${t.rating} between 0 and 5`),
  ],
)

/** A production company, keyed by its TMDB company id. Shared by every title it made. */
export const movieCompanies = pgTable('movie_companies', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  logoPath: text('logo_path'),
  originCountry: text('origin_country'),
})

/** Which companies made a title, in TMDB's order (`ord`). Replaced on every metadata fetch. */
export const movieTitleCompanies = pgTable(
  'movie_title_companies',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    companyId: integer('company_id')
      .notNull()
      .references(() => movieCompanies.id),
    ord: integer('ord').notNull(),
  },
  (t) => [primaryKey({ columns: [t.titleId, t.companyId] }), index('movie_title_companies_company_idx').on(t.companyId)],
)

/** A person (cast or crew), keyed by their TMDB person id. */
export const moviePeople = pgTable('movie_people', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  profilePath: text('profile_path'),
})

/**
 * One credit of a person on a title: `role` cast (with `character`), director, writer, producer
 * or creator (with TMDB's `job`). A person may hold several credits on one title. `ord` is the
 * credit's position in the title's credit list. Replaced on every metadata fetch.
 */
export const movieCredits = pgTable(
  'movie_credits',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    personId: integer('person_id')
      .notNull()
      .references(() => moviePeople.id),
    role: text('role').$type<MovieCreditRole>().notNull(),
    character: text('character'),
    job: text('job'),
    ord: integer('ord').notNull(),
  },
  (t) => [
    index('movie_credits_person_idx').on(t.personId),
    index('movie_credits_title_role_idx').on(t.titleId, t.role, t.ord),
    check('movie_credits_role_check', sql`${t.role} in ('cast', 'director', 'writer', 'producer', 'creator')`),
  ],
)

/** A series' episodes per season, from TMDB. Replaced on every metadata fetch. */
export const movieEpisodes = pgTable(
  'movie_episodes',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    episode: integer('episode').notNull(),
    name: text('name').notNull(),
    airDate: date('air_date', { mode: 'string' }),
    runtimeMin: integer('runtime_min'),
    overview: text('overview'),
    stillPath: text('still_path'),
  },
  (t) => [primaryKey({ columns: [t.titleId, t.season, t.episode] })],
)

/**
 * The owner's manual "finished" mark on one episode of a series, with or without a file: an
 * episode seen somewhere else. Kept apart from `movie_episodes`, which is replaced on every
 * metadata fetch. Written only by `MoviesRepo.setEpisodesWatched`.
 */
export const movieEpisodeMarks = pgTable(
  'movie_episode_marks',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    episode: integer('episode').notNull(),
    watchedAt: timestamp('watched_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.titleId, t.season, t.episode] })],
)

/**
 * The dialogue of a film (season 0, episode 0) or of one episode: the text of its English
 * subtitle as a stream source carried it (src/directStream/dialogue.ts), one line per cue,
 * `mm:ss<TAB>text`. Read once and kept, so "what is this episode about" is answered
 * without resolving again. Written only by `MoviesRepo.saveDialogue`. Stories live in
 * `movie_stories` since migration 0043; the story columns below are no longer written or read.
 */
export const movieDialogues = pgTable(
  'movie_dialogues',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    episode: integer('episode').notNull(),
    lang: text('lang').notNull().default('en'),
    /** The stream provider whose subtitle this is. */
    provider: text('provider').notNull(),
    cues: integer('cues').notNull(),
    /** The second the last line is said at. */
    lastCueS: integer('last_cue_s').notNull(),
    body: text('body').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Unused since migration 0043 copied every story into movie_stories; kept so nothing is lost. */
    story: text('story'),
    storyModel: text('story_model'),
    storyAt: timestamp('story_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.season, t.episode] }),
    check('movie_dialogues_slot_check', sql`${t.season} >= 0 and ${t.episode} >= 0 and (${t.episode} > 0 or ${t.season} = 0)`),
  ],
)

/**
 * The movie id registry (migration 0018): the id the owner types and reads, `M-23T4` (`M-` and four
 * of [0-9A-Z]; a note id has three, so the two never look alike). One row per title (season and
 * episode null) and one per episode of a series (from `movie_episodes`, or named only by a file).
 * Rows are written by database triggers on `movie_titles`, `movie_episodes` and `movie_files`
 * (`movie_ids_register`), never by application code, so every writer on either machine tags what
 * it adds; the id is `movie_next_id()`, a scrambled sequence, so it cannot repeat. An episode keeps
 * its id when `upsertTitle` deletes and re-inserts the episode rows, and a title's ids go only when
 * the title row itself is deleted. Never invent an id; resolve one with src/movies/ids.ts.
 */
export const movieIds = pgTable(
  'movie_ids',
  {
    id: text('id').primaryKey().default(sql`movie_next_id()`),
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season'),
    episode: integer('episode'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    unique('movie_ids_target_unique').on(t.titleId, t.season, t.episode).nullsNotDistinct(),
    check('movie_ids_id_format', sql`${t.id} ~ '^M-[0-9A-Z]{4}$'`),
    check('movie_ids_target_shape', sql`(${t.season} is null) = (${t.episode} is null)`),
  ],
)

/**
 * One video file on one host (migration 0017). `title_id` is null while the file is unmatched or
 * pending (a CHECK keeps `status`, `title_id` and `reason` consistent). Files are soft-deleted
 * (`deleted_at`); a live (host, path) is unique, deleted rows may repeat it. `done_at` is the
 * "moved into a Done folder" signal, `watched_at` the owner's manual per-file flag; either makes
 * the file finished (src/movies/state.ts). `source` vlc_recents marks a file known only from
 * VLC's recent list, created already deleted.
 */
export const movieFiles = pgTable(
  'movie_files',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    titleId: text('title_id').references(() => movieTitles.id),
    host: text('host').notNull(),
    /** Absolute Linux path on `host`. */
    path: text('path').notNull(),
    /** Basename of `path`; with `size` it recognizes a moved file. */
    name: text('name').notNull(),
    size: bigint('size', { mode: 'number' }),
    mtime: timestamp('mtime', { withTimezone: true, mode: 'date' }),
    durationS: real('duration_s'),
    season: integer('season'),
    episode: integer('episode'),
    absoluteEpisode: integer('absolute_episode'),
    status: text('status').$type<MovieFileStatus>().notNull(),
    reason: text('reason').$type<MovieFileReason>(),
    parsed: jsonb('parsed').$type<MovieParsedName>(),
    source: text('source').$type<MovieFileSource>().notNull().default('scan'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'date' }),
    movedAt: timestamp('moved_at', { withTimezone: true, mode: 'date' }),
    doneAt: timestamp('done_at', { withTimezone: true, mode: 'date' }),
    watchedAt: timestamp('watched_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('movie_files_live_path_uniq').on(t.host, t.path).where(sql`${t.deletedAt} is null`),
    index('movie_files_title_idx').on(t.titleId),
    index('movie_files_name_size_idx').on(t.host, t.name, t.size),
    check('movie_files_status_check', sql`${t.status} in ('matched', 'unmatched', 'pending')`),
    check('movie_files_source_check', sql`${t.source} in ('scan', 'vlc_recents')`),
    check(
      'movie_files_match_check',
      sql`(${t.status} = 'matched' and ${t.titleId} is not null and ${t.reason} is null) or (${t.status} <> 'matched' and ${t.titleId} is null)`,
    ),
  ],
)

/**
 * One play event (migration 0017; streams 0021). A file play: a VLC that notesd started (`live`,
 * updated while it plays, closed with `ended_at`), or one entry of VLC's recent list
 * (`vlc_recents`, one row per distinct position seen). A stream play (`stream`, direct streaming):
 * the daemon's player page, one row per player session (`stream_session`), updated by its position
 * reports. A file play has `file_id` and none of `title_id`, `season`, `episode`, `provider`,
 * `stream_session`; a stream play has `title_id`, `provider` and `stream_session` and no file
 * (`movie_plays_target_check`). A film's stream play has season and episode null. `position_s` null
 * means "opened, position unknown". Never deleted.
 */
export const moviePlays = pgTable(
  'movie_plays',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** The file played; null on a stream play. */
    fileId: bigint('file_id', { mode: 'number' }).references(() => movieFiles.id, { onDelete: 'cascade' }),
    /** A stream play's title; null on a file play, whose title is its file's. */
    titleId: text('title_id').references(() => movieTitles.id),
    /** A stream play's episode; both null for a film and on every file play. */
    season: integer('season'),
    episode: integer('episode'),
    /** The direct-stream provider that served a stream play (`VidFast`). */
    provider: text('provider'),
    /** The player session of a stream play: at most one open row per session. */
    streamSession: text('stream_session'),
    host: text('host').notNull(),
    source: text('source').$type<MoviePlaySource>().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }).notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'date' }),
    startPositionS: real('start_position_s'),
    positionS: real('position_s'),
    durationS: real('duration_s'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    index('movie_plays_file_started_idx').on(t.fileId, t.startedAt.desc()),
    index('movie_plays_started_idx').on(t.startedAt.desc()),
    index('movie_plays_title_started_idx').on(t.titleId, t.startedAt.desc()).where(sql`${t.titleId} is not null`),
    // MoviesRepo.recordStreamPosition's ON CONFLICT names this predicate word for word.
    uniqueIndex('movie_plays_open_session_uniq').on(t.streamSession).where(sql`${t.endedAt} is null and ${t.streamSession} is not null`),
    check('movie_plays_source_check', sql`${t.source} in ('live', 'vlc_recents', 'stream')`),
    check(
      'movie_plays_target_check',
      sql`(${t.source} = 'stream' and ${t.fileId} is null and ${t.titleId} is not null and ${t.provider} is not null and ${t.streamSession} is not null and (${t.season} is null) = (${t.episode} is null))
        or (${t.source} <> 'stream' and ${t.fileId} is not null and ${t.titleId} is null and ${t.season} is null and ${t.episode} is null and ${t.provider} is null and ${t.streamSession} is null)`,
    ),
  ],
)

/**
 * What resolving a film or an episode on one host last gave (migration 0021, direct streaming).
 * One row per (title, season, episode, host); a film is season 0, episode 0 (a primary key holds
 * no null), an episode its own numbers. Written by MoviesRepo.recordStreamSource after every
 * resolve: a success sets the provider, manifest kind, best height and English-subtitle flag,
 * `verified_at`, and clears `stale_at`; a resolve that found no source sets `stale_at` and
 * `failure` and keeps the last verified columns. A row with no verification yet is stale-only.
 * "Fresh" (the Stream grid) is repo.ts `freshStreamSourceSql`.
 */
export const movieStreamSources = pgTable(
  'movie_stream_sources',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    episode: integer('episode').notNull(),
    host: text('host').notNull(),
    provider: text('provider'),
    /** `hls`, `dash`, `mp4`: as the resolver reported it. Not a CHECK: a new kind needs no migration. */
    manifestKind: text('manifest_kind'),
    bestHeight: integer('best_height'),
    enSubtitle: boolean('en_subtitle').notNull().default(false),
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'date' }),
    staleAt: timestamp('stale_at', { withTimezone: true, mode: 'date' }),
    /** The resolve error that made the row stale (`no_source`); null while it is not stale. */
    failure: text('failure'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.season, t.episode, t.host] }),
    index('movie_stream_sources_host_verified_idx').on(t.host, t.verifiedAt.desc()),
    check('movie_stream_sources_slot_check', sql`${t.season} >= 0 and ${t.episode} >= 0 and (${t.episode} > 0 or ${t.season} = 0)`),
    check(
      'movie_stream_sources_outcome_check',
      sql`(${t.verifiedAt} is not null and ${t.provider} is not null and ${t.manifestKind} is not null)
        or (${t.verifiedAt} is null and ${t.staleAt} is not null and ${t.provider} is null and ${t.manifestKind} is null and ${t.bestHeight} is null)`,
    ),
    check('movie_stream_sources_failure_check', sql`(${t.staleAt} is null) = (${t.failure} is null)`),
  ],
)

/** How a title was last played on a host: a downloaded file in VLC is derived from `movie_plays`, never stored here. */
export const MOVIE_CHANNELS = ['cloud', 'torrent', 'site'] as const
export type MovieChannel = (typeof MOVIE_CHANNELS)[number]

/**
 * How a title was last streamed on one host, and which kinds of stream last found nothing (migration
 * 0034). One row per (title, host): a series has one, whatever the episode, since what served one
 * episode is asked first for the next. Written by MoviesRepo only: `recordChannel` when a play really
 * started (the player page's first position report, or a streaming site's player running), which also
 * clears that kind's failure; `recordChannelFailure` when every cloud provider, or every torrent,
 * found nothing. `provider` is the cloud provider's name (`VidRock`) or the streaming site's
 * (`dramacool`); `info_hash` the torrent that played; `site_url` the title's page on the site, as
 * the site's search returned it. `season` and `episode` are those of that play (null for a film).
 * A row may hold failures only (`channel` null): the title was asked for and never played.
 */
export const movieTitleChannels = pgTable(
  'movie_title_channels',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    host: text('host').notNull(),
    channel: text('channel').$type<MovieChannel>(),
    provider: text('provider'),
    infoHash: text('info_hash'),
    siteUrl: text('site_url'),
    season: integer('season'),
    episode: integer('episode'),
    playedAt: timestamp('played_at', { withTimezone: true, mode: 'date' }),
    cloudFailedAt: timestamp('cloud_failed_at', { withTimezone: true, mode: 'date' }),
    torrentFailedAt: timestamp('torrent_failed_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.host] }),
    check('movie_title_channels_channel_check', sql`${t.channel} is null or ${t.channel} in ('cloud', 'torrent', 'site')`),
    check('movie_title_channels_played_check', sql`(${t.channel} is null) = (${t.playedAt} is null)`),
    check(
      'movie_title_channels_detail_check',
      sql`(${t.channel} is distinct from 'torrent' or ${t.provider} is null)
        and (${t.channel} is not distinct from 'torrent' or ${t.infoHash} is null)
        and (${t.channel} is not distinct from 'site' or ${t.siteUrl} is null)
        and (${t.channel} is null or ${t.channel} = 'torrent' or ${t.provider} is not null)
        and (${t.channel} is distinct from 'site' or ${t.siteUrl} is not null)
        and (${t.season} is null) = (${t.episode} is null)`,
    ),
  ],
)

/**
 * What last played a title through each method on one host (migration 0036): `cloud`, `torrent`, or a
 * streaming site by its name (`idlix`). One row per (title, host, method), so a torrent that played
 * is still known after a cloud provider played the title later; `movie_title_channels` keeps only the
 * last of them. Written by MoviesRepo.recordChannel only, in the same transaction as that row.
 * `provider` is the cloud provider's name, `info_hash` the torrent, `site_url` the title's page on
 * the site; `season` and `episode` are those of that play (null for a film).
 */
export const movieTitleMethods = pgTable(
  'movie_title_methods',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    host: text('host').notNull(),
    method: text('method').notNull(),
    provider: text('provider'),
    infoHash: text('info_hash'),
    siteUrl: text('site_url'),
    season: integer('season'),
    episode: integer('episode'),
    playedAt: timestamp('played_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.host, t.method] }),
    check('movie_title_methods_slot_check', sql`(${t.season} is null) = (${t.episode} is null)`),
  ],
)

/** One title of a genre guide, as the model named it and TMDB resolved it. */
export interface GenreGuideItem {
  kind: 'movie' | 'tv'
  tmdbId: number
  title: string
  year: number | null
  releaseDate: string | null
  posterPath: string | null
  /** One line: what it shares with the title the guide was written for. */
  why: string
}

/**
 * What a genre means for one title (migration 0036): a short description and the titles of that
 * genre closest to it in tone and premise, collated once by Claude with web search when the owner
 * clicks the genre on the title's page, then read from here. One row per (title, genre, lower case).
 * Written by MoviesRepo.saveGenreGuide only. Holds no watch state: marks are read at request time.
 */
export const movieGenreGuides = pgTable(
  'movie_genre_guides',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    genre: text('genre').notNull(),
    description: text('description').notNull(),
    items: jsonb('items').$type<GenreGuideItem[]>().notNull(),
    model: text('model'),
    writtenAt: timestamp('written_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.titleId, t.genre] })],
)

/** One episode's part of a season's story (movie_stories.sections). */
export interface MovieStorySection {
  episode: number
  /** The episode's name as TMDB has it; null when it has none. */
  name: string | null
  /** What happens in it, taken from the sources alone; empty when `found` is false. */
  text: string
  /** False: no source tells this episode's story, and none is invented. */
  found: boolean
}

/** A web page a story was written from (movie_stories.sources). */
export interface MovieStorySource {
  url: string
  title: string
  /** The site's name ("Wikipedia", "Vulture"). */
  site: string
}

/** Where a story was written from. The CHECK below keeps the same list. */
export const MOVIE_STORY_ORIGINS = ['web', 'dialogue'] as const
export type MovieStoryOrigin = (typeof MOVIE_STORY_ORIGINS)[number]

/**
 * The story of a film, an episode or a season (migration 0043). Claude writes it once when the owner asks, and it is
 * read from here after that, without a model call. One row per (title, season, episode): (0, 0) is a film's story,
 * (s, e) with e > 0 an episode's, and (s, 0) with s > 0 a season's, told per episode in `sections`. `origin`
 * `dialogue`: written from the episode's subtitle (every story migration 0043 copied out of movie_dialogues);
 * `web`: written from the published recaps in `sources`. Written by MoviesRepo.saveStory only. Neon never held it,
 * so it is not in SHARED_IMPORT_TABLES (the merge copies a staged dialogue's story into it instead).
 */
export const movieStories = pgTable(
  'movie_stories',
  {
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id, { onDelete: 'cascade' }),
    season: integer('season').notNull(),
    episode: integer('episode').notNull(),
    text: text('text').notNull(),
    sections: jsonb('sections').$type<MovieStorySection[]>().notNull().default(sql`'[]'::jsonb`),
    sources: jsonb('sources').$type<MovieStorySource[]>().notNull().default(sql`'[]'::jsonb`),
    origin: text('origin').$type<MovieStoryOrigin>().notNull(),
    model: text('model'),
    writtenAt: timestamp('written_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.titleId, t.season, t.episode] }),
    check('movie_stories_slot_check', sql`${t.season} >= 0 and ${t.episode} >= 0`),
    check('movie_stories_origin_check', sql`${t.origin} in ('web', 'dialogue')`),
    check('movie_stories_lists_check', sql`jsonb_typeof(${t.sections}) = 'array' and jsonb_typeof(${t.sources}) = 'array'`),
  ],
)

/**
 * A title played on a streaming site that TMDB does not list (migration 0035), per host: it has no
 * `movie_titles` row, so it is kept here with what the site's own page says of it, and shown on the
 * Stream side from this row alone. One row per (host, site, the title's page on the site). `kind`
 * is `series` for a list of episodes (`season`, `episode`: the one last played) and `movie` for a
 * film. Written by MoviesRepo only (`keepSiteTitle`, `removeSiteTitle`).
 */
export const movieSiteTitles = pgTable(
  'movie_site_titles',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    host: text('host').notNull(),
    site: text('site').notNull(),
    siteUrl: text('site_url').notNull(),
    kind: text('kind').$type<'movie' | 'series'>().notNull(),
    name: text('name').notNull(),
    year: integer('year'),
    posterUrl: text('poster_url'),
    overview: text('overview').notNull().default(''),
    country: text('country'),
    status: text('status'),
    genres: text('genres').array().notNull().default(sql`'{}'::text[]`),
    alsoKnown: text('also_known'),
    season: integer('season'),
    episode: integer('episode'),
    playedAt: timestamp('played_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('movie_site_titles_page_uniq').on(t.host, t.site, t.siteUrl),
    check('movie_site_titles_kind_check', sql`${t.kind} in ('movie', 'series')`),
    check('movie_site_titles_slot_check', sql`(${t.season} is null) = (${t.episode} is null)`),
  ],
)

/** The closed sets of the stream tables (migration 0020). The CHECK constraints enforce the same lists. */
export const STREAM_ID_KINDS = ['tmdb', 'imdb', 'anilist'] as const
export type StreamIdKind = (typeof STREAM_ID_KINDS)[number]
/** A provider's last outcome on a host. A skipped provider (browser-only, no template) is not one: a skip leaves health alone. */
export const STREAM_HEALTH_OUTCOMES = ['resolved', 'no_stream', 'bot_check', 'error'] as const
export type StreamHealthOutcome = (typeof STREAM_HEALTH_OUTCOMES)[number]
export const STREAM_MANIFEST_KINDS = ['hls', 'dash', 'mp4'] as const
export type StreamManifestKind = (typeof STREAM_MANIFEST_KINDS)[number]

/**
 * The direct-streaming provider registry (migration 0020), one per database. A provider is an
 * embed address template keyed by the TMDB (or IMDb) id: `movie` has `{id}`, `tv` adds `{season}` and
 * `{episode}` (null: no episode template known). `origin_site` null means the row comes from the
 * checked-in seed, which the daemon syncs at every start; a site's address means /update-cloud-source
 * added it, and the seed never rewrites or deletes it. A seed row the seed no longer names is deleted
 * at the next start (health cascades; movie_stream_sources and plays name providers as text).
 */
export const streamProviders = pgTable(
  'stream_providers',
  {
    name: text('name').primaryKey(),
    idKind: text('id_kind').$type<StreamIdKind>().notNull().default('tmdb'),
    movie: text('movie').notNull(),
    tv: text('tv'),
    browserOnly: boolean('browser_only').notNull().default(false),
    /** What the seed or the site says; this host's measurement is in stream_provider_health. */
    enSubtitle: boolean('en_subtitle'),
    notes: text('notes').notNull().default(''),
    originSite: text('origin_site'),
    addedAt: timestamp('added_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [check('stream_providers_id_kind_check', sql`${t.idKind} in ('tmdb', 'imdb', 'anilist')`)],
)

/**
 * What resolving a provider through this host's streaming Chrome has shown (migration 0020): one row
 * per provider and host, written after every resolve. `recent_s` keeps the last ten times to a
 * stream, newest last; the median is computed at read time.
 */
export const streamProviderHealth = pgTable(
  'stream_provider_health',
  {
    name: text('name')
      .notNull()
      .references(() => streamProviders.name, { onDelete: 'cascade', onUpdate: 'cascade' }),
    host: text('host').notNull(),
    lastOutcome: text('last_outcome').$type<StreamHealthOutcome>().notNull(),
    lastDetail: text('last_detail').notNull().default(''),
    successes: integer('successes').notNull().default(0),
    failures: integer('failures').notNull().default(0),
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true, mode: 'date' }),
    lastFailureAt: timestamp('last_failure_at', { withTimezone: true, mode: 'date' }),
    recentS: real('recent_s').array().notNull().default(sql`'{}'::real[]`),
    manifestKind: text('manifest_kind').$type<StreamManifestKind>(),
    bestHeight: integer('best_height'),
    enSubtitle: boolean('en_subtitle'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.name, t.host] }),
    check('stream_provider_health_outcome_check', sql`${t.lastOutcome} in ('resolved', 'no_stream', 'bot_check', 'error')`),
    check('stream_provider_health_manifest_kind_check', sql`${t.manifestKind} in ('hls', 'dash', 'mp4')`),
  ],
)

/**
 * The Stream side's "Trending" section: per host, the titles with the most seeders on the torrent indexes
 * that the owner has not seen (src/directStream/trending/). The only writer is TrendingRepo; a build replaces
 * the host's rows. `seeds`/`index`/`info_hash`/`release_name` are the best listing (the index's claim).
 * Seen, watched and not-interested are not stored here: they are read from movie_titles at read time.
 */
export const streamTrending = pgTable(
  'stream_trending',
  {
    host: text('host').notNull(),
    titleId: text('title_id')
      .notNull()
      .references(() => movieTitles.id),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    imdbId: text('imdb_id').notNull(),
    /** 1 is the most seeded of its kind. */
    rank: integer('rank').notNull(),
    seeds: integer('seeds').notNull(),
    index: text('index').notNull(),
    infoHash: text('info_hash').notNull(),
    releaseName: text('release_name').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    listedAt: timestamp('listed_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.host, t.titleId] }),
    index('stream_trending_rank_idx').on(t.host, t.kind, t.rank),
    check('stream_trending_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check('stream_trending_seeds_check', sql`${t.seeds} >= 0 and ${t.rank} > 0`),
  ],
)

/** What a stream cache is doing (src/directStream/cache/). The CHECK below keeps the same list. */
export const STREAM_CACHE_STATES = ['downloading', 'ready', 'failed'] as const
export type StreamCacheState = (typeof STREAM_CACHE_STATES)[number]
/** What a cache holds: one HLS rendition, or one plain file. DASH is never cached (cache_unsupported). */
export const STREAM_CACHE_KINDS = ['hls', 'mp4'] as const
export type StreamCacheKind = (typeof STREAM_CACHE_KINDS)[number]

/**
 * One film or episode downloaded to one host's disk for playing without the stream host (migration
 * 0029). Written only by DirectStreamRepo (src/directStream/repo.ts). The files live in that host's
 * cache folder (`<dataDir>/movies/stream-cache/<id>/`), so the other machine lists the row with
 * `available: false`. One row per title slot and host; a film is season 0, episode 0, as in
 * movie_stream_sources. A row is deleted with its files (DELETE /api/stream/cache/:id) and by
 * nothing else. `error` is set exactly when the cache failed; `completed_at` exactly when it is ready.
 */
export const streamCaches = pgTable(
  'stream_caches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    host: text('host').notNull(),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    season: integer('season').notNull().default(0),
    episode: integer('episode').notNull().default(0),
    /** The tallest rendition asked for; null: the tallest there is. */
    maxHeight: integer('max_height'),
    provider: text('provider'),
    manifestKind: text('manifest_kind').$type<StreamCacheKind>(),
    /** The cached rendition's height (its RESOLUTION, else the resolver's best_height); null when unknown. */
    height: integer('height'),
    /** The cached audio's language: the audio rendition's LANGUAGE, else the title's original language. */
    audioLang: text('audio_lang'),
    subtitle: boolean('subtitle').notNull().default(false),
    state: text('state').$type<StreamCacheState>().notNull().default('downloading'),
    segmentsTotal: integer('segments_total').notNull().default(0),
    segmentsDone: integer('segments_done').notNull().default(0),
    bytes: bigint('bytes', { mode: 'number' }).notNull().default(0),
    durationS: real('duration_s'),
    /** Resolves this cache made: the first, and one more each time the host refused a token. */
    resolves: integer('resolves').notNull().default(0),
    error: text('error'),
    errorDetail: text('error_detail'),
    /** Started by the player page on a pause, not asked for by the owner: cleared by itself once it is old (cache/service.ts). */
    auto: boolean('auto').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    uniqueIndex('stream_caches_slot_host_idx').on(t.kind, t.tmdbId, t.season, t.episode, t.host),
    index('stream_caches_host_state_idx').on(t.host, t.state),
    check('stream_caches_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check(
      'stream_caches_slot_check',
      sql`${t.tmdbId} > 0 and ((${t.kind} = 'movie' and ${t.season} = 0 and ${t.episode} = 0) or (${t.kind} = 'tv' and ${t.season} >= 0 and ${t.episode} > 0))`,
    ),
    check('stream_caches_state_check', sql`${t.state} in ('downloading', 'ready', 'failed')`),
    check('stream_caches_manifest_kind_check', sql`${t.manifestKind} is null or ${t.manifestKind} in ('hls', 'mp4')`),
    check(
      'stream_caches_counts_check',
      sql`${t.segmentsDone} >= 0 and ${t.segmentsDone} <= ${t.segmentsTotal} and ${t.bytes} >= 0 and ${t.resolves} >= 0`,
    ),
    check('stream_caches_max_height_check', sql`${t.maxHeight} is null or ${t.maxHeight} > 0`),
    check('stream_caches_failed_check', sql`(${t.state} = 'failed') = (${t.error} is not null)`),
    check(
      'stream_caches_ready_check',
      sql`(${t.state} = 'ready') = (${t.completedAt} is not null) and (${t.state} <> 'ready' or (${t.provider} is not null and ${t.manifestKind} is not null and ${t.segmentsDone} = ${t.segmentsTotal}))`,
    ),
  ],
)

/** What a torrent download is doing (src/directStream/torrent/). The CHECK below keeps the same list. */
export const STREAM_TORRENT_STATES = ['downloading', 'ready', 'failed'] as const
export type StreamTorrentState = (typeof STREAM_TORRENT_STATES)[number]
/**
 * One chosen file of a torrent download: its index in the torrent, its path inside it, its size. `remuxed`: the video
 * lives as its whole remux only (`notesd-remux/<index>/`); its original was deleted, and the torrent is no longer
 * seeded or fetched for it (TorrentStreams.dropOriginals).
 */
export interface StreamTorrentFile {
  index: number
  path: string
  length: number
  remuxed?: true
}

/**
 * One torrent download on one host (migration 0031, torrent-stream-source phase 1). Written only by
 * TorrentsRepo (src/directStream/torrent/repo.ts). The files live in that host's torrent folder
 * (`<NOTESD_TORRENT_DIR>/<info hash>/`), so the other machine lists the row with `available: false`.
 * One row per host, info hash and episode (a film is season 0, episode 0, as in stream_caches): a season
 * pack has a row for every episode chosen from it, each with its own files, state and play, so watching
 * E02 never forgets E01's file. A film's row opened for another title forgets its chosen files. `files`
 * are the slot's chosen files only (the video and its subtitles), `file_index` the video. `error` is set exactly when it
 * failed; `completed_at` exactly when it is ready, which needs a chosen video. `kept_at` (migration 0043) is set while
 * the owner keeps the torrent as a download (TorrentsRepo.setKept): the age and budget prunes leave it alone.
 */
export const streamTorrents = pgTable(
  'stream_torrents',
  {
    host: text('host').notNull(),
    infoHash: text('info_hash').notNull(),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    season: integer('season').notNull().default(0),
    episode: integer('episode').notNull().default(0),
    /** The torrent's own name (its file list's root). */
    name: text('name').notNull(),
    /** The release name the index listed; null when it was opened by hash alone. */
    release: text('release'),
    trackers: jsonb('trackers').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    fileIndex: integer('file_index'),
    files: jsonb('files').$type<StreamTorrentFile[]>().notNull().default(sql`'[]'::jsonb`),
    fileLength: bigint('file_length', { mode: 'number' }),
    bytesDone: bigint('bytes_done', { mode: 'number' }).notNull().default(0),
    durationS: real('duration_s'),
    state: text('state').$type<StreamTorrentState>().notNull().default('downloading'),
    error: text('error'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
    /** The video was last read through the file route; downloads not played for NOTESD_TORRENT_KEEP_DAYS are deleted. */
    playedAt: timestamp('played_at', { withTimezone: true, mode: 'date' }),
    /** The owner asked for this torrent as a download (stream_downloads): kept through both prunes until deleted. Null: not the owner's. */
    keptAt: timestamp('kept_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    primaryKey({ columns: [t.host, t.infoHash, t.season, t.episode] }),
    index('stream_torrents_slot_idx').on(t.kind, t.tmdbId, t.season, t.episode, t.host),
    check('stream_torrents_info_hash_check', sql`${t.infoHash} ~ '^[0-9a-f]{40}$'`),
    check('stream_torrents_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check(
      'stream_torrents_slot_check',
      sql`${t.tmdbId} > 0 and ((${t.kind} = 'movie' and ${t.season} = 0 and ${t.episode} = 0) or (${t.kind} = 'tv' and ${t.season} >= 0 and ${t.episode} > 0))`,
    ),
    check('stream_torrents_state_check', sql`${t.state} in ('downloading', 'ready', 'failed')`),
    check('stream_torrents_failed_check', sql`(${t.state} = 'failed') = (${t.error} is not null)`),
    check(
      'stream_torrents_ready_check',
      sql`(${t.state} = 'ready') = (${t.completedAt} is not null) and (${t.state} <> 'ready' or ${t.fileIndex} is not null)`,
    ),
    check(
      'stream_torrents_counts_check',
      sql`${t.bytesDone} >= 0 and (${t.fileLength} is null or ${t.fileLength} >= 0) and (${t.fileIndex} is null or ${t.fileIndex} >= 0) and (${t.durationS} is null or ${t.durationS} > 0)`,
    ),
  ],
)

/**
 * What this machine knows of one torrent whatever title it was opened for (migration 0042): a dub is a dub for every
 * title. Written only by TorrentMarksRepo (src/directStream/torrent/marks.ts). `tag_languages` are the audio languages
 * the chosen file's own tags named when it was last probed (empty: none, or only `und`); `heard_language` is what
 * Whisper heard in it when the tags named none (torrent audio check), a 2-letter code, with how sure it was;
 * `blacklisted_at` is set while the owner keeps it out of every play (the torrent candidates list, the
 * `direct_stream_torrents` tool). Neon never held it, so it is not in SHARED_IMPORT_TABLES.
 */
export const streamTorrentMarks = pgTable(
  'stream_torrent_marks',
  {
    infoHash: text('info_hash').primaryKey(),
    /** The release or torrent name last seen for it; null when only its hash is known. */
    name: text('name'),
    tagLanguages: jsonb('tag_languages').$type<string[]>(),
    heardLanguage: text('heard_language'),
    heardProbability: real('heard_probability'),
    heardAt: timestamp('heard_at', { withTimezone: true, mode: 'date' }),
    blacklistedAt: timestamp('blacklisted_at', { withTimezone: true, mode: 'date' }),
    blacklistReason: text('blacklist_reason'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    check('stream_torrent_marks_info_hash_check', sql`${t.infoHash} ~ '^[0-9a-f]{40}$'`),
    check('stream_torrent_marks_heard_check', sql`(${t.heardLanguage} is null) = (${t.heardAt} is null)`),
    check('stream_torrent_marks_reason_check', sql`${t.blacklistedAt} is not null or ${t.blacklistReason} is null`),
  ],
)

/** How a download was asked to fetch (src/directStream/downloads/). The CHECK below keeps the same list. */
export const STREAM_DOWNLOAD_VIAS = ['auto', 'torrent', 'cloud'] as const
export type StreamDownloadVia = (typeof STREAM_DOWNLOAD_VIAS)[number]
/** Where a download is. The CHECK below keeps the same list. */
export const STREAM_DOWNLOAD_STATES = ['queued', 'running', 'paused', 'done', 'failed'] as const
export type StreamDownloadState = (typeof STREAM_DOWNLOAD_STATES)[number]
/** What a download fetches from: a torrent (`source_id` its info hash) or the cloud cache (`source_id` the stream_caches id). */
export const STREAM_DOWNLOAD_SOURCES = ['torrent', 'cloud'] as const
export type StreamDownloadSource = (typeof STREAM_DOWNLOAD_SOURCES)[number]

/**
 * One film or episode the owner asked to download to one host (migration 0043): the Download button, or
 * `direct_stream_cache` with a torrent. Written only by DownloadsRepo (src/directStream/downloads/repo.ts). The files
 * land in that host's torrent folder or stream cache, so the other machine lists the row with `available: false`. A
 * film is season 0, episode 0, as in stream_caches. One row per slot and host is open (not `done`) at a time; a season
 * click makes one row per episode under one `batch`. `via` is what was asked (`auto`: a 1080p torrent first, then
 * cloud); `info_hash` a torrent picked by hand, only with `via = 'torrent'`. `source`/`source_id` are what it fetches
 * from, set once chosen. `bytes_*` are the last progress written, which a daemon start carries on from (toResume).
 * `error` is set exactly when it failed (`cancelled` when the owner cancelled it); `completed_at` exactly when it is
 * done, which needs a source. Neon never held it, so it is not in SHARED_IMPORT_TABLES.
 */
export const streamDownloads = pgTable(
  'stream_downloads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    host: text('host').notNull(),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    season: integer('season').notNull().default(0),
    episode: integer('episode').notNull().default(0),
    via: text('via').$type<StreamDownloadVia>().notNull().default('auto'),
    infoHash: text('info_hash'),
    batch: uuid('batch'),
    state: text('state').$type<StreamDownloadState>().notNull().default('queued'),
    source: text('source').$type<StreamDownloadSource>(),
    sourceId: text('source_id'),
    bytesDone: bigint('bytes_done', { mode: 'number' }).notNull().default(0),
    bytesTotal: bigint('bytes_total', { mode: 'number' }),
    error: text('error'),
    errorDetail: text('error_detail'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'date' }),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    uniqueIndex('stream_downloads_open_slot_idx').on(t.host, t.kind, t.tmdbId, t.season, t.episode).where(sql`${t.state} <> 'done'`),
    index('stream_downloads_host_state_idx').on(t.host, t.state, t.createdAt),
    check('stream_downloads_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check(
      'stream_downloads_slot_check',
      sql`${t.tmdbId} > 0 and ((${t.kind} = 'movie' and ${t.season} = 0 and ${t.episode} = 0) or (${t.kind} = 'tv' and ${t.season} >= 0 and ${t.episode} > 0))`,
    ),
    check('stream_downloads_via_check', sql`${t.via} in ('auto', 'torrent', 'cloud')`),
    check('stream_downloads_state_check', sql`${t.state} in ('queued', 'running', 'paused', 'done', 'failed')`),
    check('stream_downloads_info_hash_check', sql`${t.infoHash} is null or (${t.via} = 'torrent' and ${t.infoHash} ~ '^[0-9a-f]{40}$')`),
    check(
      'stream_downloads_source_check',
      sql`(${t.source} is null) = (${t.sourceId} is null) and (${t.source} is null or ${t.source} in ('torrent', 'cloud')) and (${t.source} is distinct from 'torrent' or ${t.sourceId} ~ '^[0-9a-f]{40}$')`,
    ),
    check('stream_downloads_failed_check', sql`(${t.state} = 'failed') = (${t.error} is not null)`),
    check('stream_downloads_done_check', sql`(${t.state} = 'done') = (${t.completedAt} is not null) and (${t.state} <> 'done' or ${t.source} is not null)`),
    check('stream_downloads_counts_check', sql`${t.bytesDone} >= 0 and (${t.bytesTotal} is null or ${t.bytesTotal} >= 0)`),
  ],
)

/** Which service entry made a play log row (src/directStream/playLog/). The CHECK below keeps the same list. */
export const STREAM_PLAY_VIAS = ['play', 'cache', 'continue', 'episode'] as const
export type StreamPlayVia = (typeof STREAM_PLAY_VIAS)[number]
/** How the ask named its source: a provider by name, a codename's kind, a magnet (`torrent`). Null: none named. */
export const STREAM_PLAY_ASKED = ['provider', 'cloud', 'torrent'] as const
export type StreamPlayAsked = (typeof STREAM_PLAY_ASKED)[number]
/** `failed`: no session; `no_picture`: a session whose page never reported; `played`: at least one report; `site`: a streaming site took it. */
export const STREAM_PLAY_OUTCOMES = ['failed', 'no_picture', 'played', 'site'] as const
export type StreamPlayOutcome = (typeof STREAM_PLAY_OUTCOMES)[number]
export const STREAM_PLAY_CHANNELS = ['cloud', 'torrent', 'cache', 'site'] as const
export type StreamPlayChannel = (typeof STREAM_PLAY_CHANNELS)[number]
/** Why a session's row was closed. Null while it is open. `yielded`: a soak play let go of the line for the stream on screen. */
export const STREAM_PLAY_ENDS = ['finished', 'closed', 'replaced', 'expired', 'restart', 'yielded'] as const
export type StreamPlayEnd = (typeof STREAM_PLAY_ENDS)[number]

/**
 * One stream play ask on this host whose title is known (migration 0044): the play, the Cache page's play, a page
 * carrying on after a restart, the player's previous/next episode. Written only by PlayLogRepo
 * (src/directStream/playLog/repo.ts) through PlayLog, which never fails, delays or changes a play. A failed ask
 * keeps its outcome word, its redacted detail and the word each channel ended with (`cloud_failure`,
 * `torrent_failure`; null: that channel was not asked). A session's row holds the page's counters summed over every
 * page load and is closed with `ended`. A `played` row is a successful streaming attempt whatever its length.
 * `soak`: the ask was a soak play (the soak screen); `shared_line`: a soak play measured while a stream was on
 * screen, which the health view leaves out (only a soak row can be on a shared line).
 * Neon never held it, so it is not in SHARED_IMPORT_TABLES.
 */
export const streamPlayLog = pgTable(
  'stream_play_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    host: text('host').notNull(),
    askedAt: timestamp('asked_at', { withTimezone: true, mode: 'date' }).notNull(),
    via: text('via').$type<StreamPlayVia>().notNull(),
    kind: text('kind').$type<MovieTitleKind>().notNull(),
    tmdbId: integer('tmdb_id').notNull(),
    season: integer('season'),
    episode: integer('episode'),
    asked: text('asked').$type<StreamPlayAsked>(),
    outcome: text('outcome').$type<StreamPlayOutcome>().notNull(),
    failure: text('failure'),
    failureDetail: text('failure_detail'),
    cloudFailure: text('cloud_failure'),
    torrentFailure: text('torrent_failure'),
    resolveMs: integer('resolve_ms'),
    session: text('session'),
    channel: text('channel').$type<StreamPlayChannel>(),
    providerFirst: text('provider_first'),
    providerLast: text('provider_last'),
    infoHash: text('info_hash'),
    torrentIndex: text('torrent_index'),
    seeds: integer('seeds'),
    filmKbps: integer('film_kbps'),
    height: integer('height'),
    firstFrameMs: integer('first_frame_ms'),
    playedMs: integer('played_ms').notNull().default(0),
    stalls: integer('stalls').notNull().default(0),
    stalledMs: integer('stalled_ms').notNull().default(0),
    waits: integer('waits').notNull().default(0),
    waitedMs: integer('waited_ms').notNull().default(0),
    errors: integer('errors').notNull().default(0),
    autoSwitches: integer('auto_switches').notNull().default(0),
    ownerSwitches: integer('owner_switches').notNull().default(0),
    refreshes: integer('refreshes').notNull().default(0),
    switchNote: text('switch_note'),
    subtitleSource: text('subtitle_source'),
    soak: boolean('soak').notNull().default(false),
    sharedLine: boolean('shared_line').notNull().default(false),
    ended: text('ended').$type<StreamPlayEnd>(),
    endedAt: timestamp('ended_at', { withTimezone: true, mode: 'date' }),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('stream_play_log_session_idx').on(t.session).where(sql`${t.session} is not null`),
    index('stream_play_log_host_asked_idx').on(t.host, t.askedAt),
    check('stream_play_log_kind_check', sql`${t.kind} in ('movie', 'tv')`),
    check(
      'stream_play_log_slot_check',
      sql`${t.tmdbId} > 0 and ((${t.kind} = 'movie' and ${t.season} is null and ${t.episode} is null) or (${t.kind} = 'tv' and ${t.season} >= 0 and ${t.episode} > 0))`,
    ),
    check('stream_play_log_via_check', sql`${t.via} in ('play', 'cache', 'continue', 'episode')`),
    check('stream_play_log_asked_check', sql`${t.asked} is null or ${t.asked} in ('provider', 'cloud', 'torrent')`),
    check('stream_play_log_outcome_check', sql`${t.outcome} in ('failed', 'no_picture', 'played', 'site')`),
    check(
      'stream_play_log_failed_check',
      sql`(${t.outcome} = 'failed') = (${t.failure} is not null) and (${t.outcome} = 'failed' or (${t.failureDetail} is null and ${t.cloudFailure} is null and ${t.torrentFailure} is null))`,
    ),
    check('stream_play_log_session_check', sql`(${t.outcome} in ('no_picture', 'played')) = (${t.session} is not null)`),
    check(
      'stream_play_log_channel_check',
      sql`(${t.channel} is null or ${t.channel} in ('cloud', 'torrent', 'cache', 'site')) and (${t.outcome} = 'failed') = (${t.channel} is null) and (${t.outcome} = 'site') = (${t.channel} is not distinct from 'site')`,
    ),
    check(
      'stream_play_log_ended_check',
      sql`(${t.ended} is null or ${t.ended} in ('finished', 'closed', 'replaced', 'expired', 'restart', 'yielded')) and (${t.ended} is null) = (${t.endedAt} is null) and (${t.ended} is null or ${t.session} is not null)`,
    ),
    check('stream_play_log_shared_line_check', sql`${t.soak} or not ${t.sharedLine}`),
    check(
      'stream_play_log_counts_check',
      sql`${t.playedMs} >= 0 and ${t.stalls} >= 0 and ${t.stalledMs} >= 0 and ${t.waits} >= 0 and ${t.waitedMs} >= 0 and ${t.errors} >= 0 and ${t.autoSwitches} >= 0 and ${t.ownerSwitches} >= 0 and ${t.refreshes} >= 0 and (${t.resolveMs} is null or ${t.resolveMs} >= 0) and (${t.firstFrameMs} is null or ${t.firstFrameMs} >= 0)`,
    ),
  ],
)

export type StreamTorrentMarkRow = typeof streamTorrentMarks.$inferSelect

export type NoteRow = typeof notes.$inferSelect
export type NewNoteRow = typeof notes.$inferInsert
export type NoteImageRow = typeof noteImages.$inferSelect
export type NewNoteImageRow = typeof noteImages.$inferInsert
export type NoteFileRow = typeof noteFiles.$inferSelect
export type NewNoteFileRow = typeof noteFiles.$inferInsert
export type NoteRevisionRow = typeof noteRevisions.$inferSelect
export type NewNoteRevisionRow = typeof noteRevisions.$inferInsert
export type ChatImageRow = typeof chatImages.$inferSelect
export type NewChatImageRow = typeof chatImages.$inferInsert
export type NoteImageEmbeddingRow = typeof noteImageEmbeddings.$inferSelect
export type ChatThreadRow = typeof chatThreads.$inferSelect
export type ChatMessageRow = typeof chatMessages.$inferSelect
export type ChatMessageRevisionRow = typeof chatMessageRevisions.$inferSelect
export type ChatMessageAttachmentRow = typeof chatMessageAttachments.$inferSelect
export type CcSessionRow = typeof ccSessions.$inferSelect
export type NewCcSessionRow = typeof ccSessions.$inferInsert
export type CcSessionEmbeddingRow = typeof ccSessionEmbeddings.$inferSelect
export type CcSessionPromptRow = typeof ccSessionPrompts.$inferSelect
export type NewCcSessionPromptRow = typeof ccSessionPrompts.$inferInsert
export type CcSessionPromptImageRow = typeof ccSessionPromptImages.$inferSelect
export type NewCcSessionPromptImageRow = typeof ccSessionPromptImages.$inferInsert
export type CcSessionReplyRow = typeof ccSessionReplies.$inferSelect
export type NewCcSessionReplyRow = typeof ccSessionReplies.$inferInsert
export type CcSessionReplyEmbeddingRow = typeof ccSessionReplyEmbeddings.$inferSelect
export type CcPendingSpawnRow = typeof ccPendingSpawns.$inferSelect
export type AppSettingRow = typeof appSettings.$inferSelect
export type AdversaryReviewRow = typeof adversaryReviews.$inferSelect
export type NewAdversaryReviewRow = typeof adversaryReviews.$inferInsert
export type MovieTitleRow = typeof movieTitles.$inferSelect
export type MovieCompanyRow = typeof movieCompanies.$inferSelect
export type MoviePersonRow = typeof moviePeople.$inferSelect
export type MovieCreditRow = typeof movieCredits.$inferSelect
export type MovieEpisodeRow = typeof movieEpisodes.$inferSelect
export type MovieFileRow = typeof movieFiles.$inferSelect
export type MoviePlayRow = typeof moviePlays.$inferSelect
export type MovieStreamSourceRow = typeof movieStreamSources.$inferSelect
export type MovieTitleChannelRow = typeof movieTitleChannels.$inferSelect
export type MovieTitleMethodRow = typeof movieTitleMethods.$inferSelect
export type MovieGenreGuideRow = typeof movieGenreGuides.$inferSelect
export type MovieSiteTitleRow = typeof movieSiteTitles.$inferSelect
export type MovieDialogueRow = typeof movieDialogues.$inferSelect
export type StreamProviderRow = typeof streamProviders.$inferSelect
export type StreamProviderHealthRow = typeof streamProviderHealth.$inferSelect
export type StreamTrendingRow = typeof streamTrending.$inferSelect
export type StreamCacheRow = typeof streamCaches.$inferSelect
export type StreamTorrentRow = typeof streamTorrents.$inferSelect
export type MovieStoryRow = typeof movieStories.$inferSelect
export type StreamDownloadRow = typeof streamDownloads.$inferSelect
export type StreamPlayLogRow = typeof streamPlayLog.$inferSelect
export type NewStreamPlayLogRow = typeof streamPlayLog.$inferInsert

/**
 * Reminders for the owner (migration 0045). Written only by RemindersRepo (src/reminders/repo.ts). The notes-session hook
 * shows a reminder at a fresh Claude Code start once `due_at` has passed, in its `repo` (null: every repository), at most
 * once every 20 hours (`last_shown_at`), until `done_at` is set by the `remind` tool. `seed_key` is set only on the
 * reminders the daemon stores itself at start (src/reminders/seeds.ts), each once. Neon never held it, so it is not in
 * SHARED_IMPORT_TABLES.
 */
export const reminders = pgTable(
  'reminders',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    seedKey: text('seed_key').unique(),
    body: text('body').notNull(),
    repo: text('repo'),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'date' }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    doneAt: timestamp('done_at', { withTimezone: true, mode: 'date' }),
    lastShownAt: timestamp('last_shown_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    check('reminders_body_check', sql`length(${t.body}) between 1 and 2000`),
    check('reminders_repo_check', sql`${t.repo} is null or length(${t.repo}) between 1 and 200`),
    check('reminders_seed_key_check', sql`${t.seedKey} is null or length(${t.seedKey}) between 1 and 100`),
    index('reminders_open_idx').on(t.dueAt).where(sql`${t.doneAt} is null`),
  ],
)

export type ReminderRow = typeof reminders.$inferSelect

/**
 * The Jira watch (migrations 0046 to 0048 and 0050, src/jira/*). Written only by JiraWatchRepo (src/jira/repo.ts). `jira_watch_state` is
 * one row: `since` is when this machine first watched, and only a ticket Jira created after it ever opens a session.
 * It also holds the auto-merge switch (off until the owner flips it) and the queue's halt: the ticket whose merge
 * failed, why, and when; all three are set, or none.
 * `jira_watch_issues` is one row per ticket a session was opened (or tried) for, so a ticket opens one session, once,
 * whoever opened it: the watch (`source` 'watch') or the owner with `/fix-jira-ticket` (`source` 'manual').
 * `merge_state` is the auto-merge queue's: null (never typed into), 'sent' (claimed, written BEFORE the prompt is
 * typed, so a ticket is typed into at most once), then one of 'merged', 'comment-only', 'failed', which are final.
 * The check constraints keep the merge times consistent with it.
 * Per machine, never on Neon: not in SHARED_IMPORT_TABLES.
 */
export const jiraWatchState = pgTable(
  'jira_watch_state',
  {
    id: integer('id').primaryKey(),
    since: timestamp('since', { withTimezone: true, mode: 'date' }).notNull(),
    /** The auto-merge switch (migration 0050). Flipped only with POST /api/jira/auto-merge. */
    autoMerge: boolean('auto_merge').notNull().default(false),
    /** The queue's halt (migration 0050): set by a failed merge, cleared with POST /api/jira/auto-merge/resume. */
    autoMergeHaltedKey: text('auto_merge_halted_key'),
    autoMergeHaltedReason: text('auto_merge_halted_reason'),
    autoMergeHaltedAt: timestamp('auto_merge_halted_at', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    check('jira_watch_state_one_row', sql`${t.id} = 1`),
    check(
      'jira_watch_state_halt_check',
      sql`(${t.autoMergeHaltedKey} is null) = (${t.autoMergeHaltedReason} is null) and (${t.autoMergeHaltedKey} is null) = (${t.autoMergeHaltedAt} is null)`,
    ),
  ],
)

export const jiraWatchIssues = pgTable(
  'jira_watch_issues',
  {
    key: text('key').primaryKey(),
    summary: text('summary').notNull(),
    issueCreatedAt: timestamp('issue_created_at', { withTimezone: true, mode: 'date' }).notNull(),
    status: text('status').notNull(),
    attempts: integer('attempts').notNull().default(0),
    window: text('window'),
    /** The Claude Code session opened for the ticket (migration 0047): the id notesd gave it with `--session-id`. */
    sessionId: text('session_id'),
    /** Who opened the session (migration 0048): the watch, or the owner by hand. Only the watch's count against its daily cap. */
    source: text('source').notNull().default('watch'),
    /** The note holding the ticket's link that was linked to the session's node (migration 0048); null until that node exists. */
    noteId: text('note_id'),
    lastError: text('last_error'),
    seenAt: timestamp('seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    spawnedAt: timestamp('spawned_at', { withTimezone: true, mode: 'date' }),
    /** The auto-merge queue's state of this ticket (migration 0050): null, 'sent', 'merged', 'comment-only' or 'failed'. */
    mergeState: text('merge_state'),
    /** When the queue claimed the ticket, just before typing into its session (migration 0050). */
    mergeSentAt: timestamp('merge_sent_at', { withTimezone: true, mode: 'date' }),
    /** When the queue recorded the final state (migration 0050). */
    mergeDoneAt: timestamp('merge_done_at', { withTimezone: true, mode: 'date' }),
    /** Why a merge failed, or what the result line said, cut to 500 characters (migration 0050). */
    mergeDetail: text('merge_detail'),
  },
  (t) => [
    check('jira_watch_issues_key_check', sql`length(${t.key}) between 1 and 64`),
    check('jira_watch_issues_status_check', sql`${t.status} in ('spawned', 'failed')`),
    check('jira_watch_issues_source_check', sql`${t.source} in ('watch', 'manual')`),
    check('jira_watch_issues_merge_state_check', sql`${t.mergeState} in ('sent', 'merged', 'comment-only', 'failed')`),
    check(
      'jira_watch_issues_merge_times_check',
      sql`case when ${t.mergeState} is null then ${t.mergeSentAt} is null and ${t.mergeDoneAt} is null when ${t.mergeState} = 'sent' then ${t.mergeSentAt} is not null and ${t.mergeDoneAt} is null else ${t.mergeSentAt} is not null and ${t.mergeDoneAt} is not null end`,
    ),
    index('jira_watch_issues_spawned_idx').on(t.spawnedAt),
  ],
)

export type JiraWatchIssueRow = typeof jiraWatchIssues.$inferSelect
