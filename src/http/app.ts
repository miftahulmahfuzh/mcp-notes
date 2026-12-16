import { Hono, type MiddlewareHandler } from 'hono';
import type { ChatBackend } from '../chat/backend.js';
import type { ReadOnlySource } from '../connectors/types.js';
import type { AppDeps } from '../deps.js';
import { dbChatUploadSource } from '../embeddings/chatUploads.js';
import { wallUrlForPort } from '../mcp/instructions.js';
import { handleMcpRequest } from '../mcp/server.js';
import type { ToolDeps } from '../mcp/tools.js';
import { movieToolDeps } from '../mcp/movieTools.js';
import { directStreamToolDeps } from '../mcp/directStreamTools.js';
import { streamCacheToolDeps } from '../mcp/streamCacheTools.js';
import { subtitleCheckToolDeps } from '../mcp/subtitleCheckTools.js';
import { sessionsReadDeps, type SessionsReadOverrides } from '../sessions/readModel.js';
import type { SessionResumer } from '../sessions/resume.js';
import { adversaryApiRoutes } from './adversaryApi.js';
import { apiRoutes } from './api.js';
import { chatHistoryRoutes } from './chatApi.js';
import { chatImageRoutes } from './chatImages.js';
import { fileRoutes } from './files.js';
import { captureRoutes } from './capture.js';
import { imageRoutes } from './images.js';
import { moviesApiRoutes } from './moviesApi.js';
import { moviesGuideRoutes } from './moviesGuideApi.js';
import { moviesPlayRoutes } from './moviesPlayApi.js';
import { sitePlayRoutes } from './sitePlayApi.js';
import { revealRoutes, type RevealDeps } from './reveal.js';
import { isLoopbackUrl } from './sameOrigin.js';
import { sessionHookRoutes } from './sessionHooks.js';
import { defaultSessionResumer, sessionResumeRoutes } from './sessionResume.js';
import { debugApiRoutes } from './debugApi.js';
import { directStreamRoutes } from './directStreamApi.js';
import { streamEvidenceRoutes } from './streamEvidenceApi.js';
import { streamCacheRoutes } from './streamCacheApi.js';
import { streamDownloadsRoutes } from './streamDownloadsApi.js';
import { streamCachePlayRoutes } from './streamCachePlayApi.js';
import { streamTorrentRoutes } from './streamTorrentApi.js';
import { streamTorrentCandidatesRoutes } from './streamTorrentCandidatesApi.js';
import { streamDiskRoutes } from './streamDiskApi.js';
import { streamHealthRoutes } from './streamHealthApi.js';
import { streamHealthReader } from '../directStream/playLog/health.js';
import { streamReportRoutes } from './streamReportApi.js';
import { streamTorrentCuesRoutes } from './streamTorrentCuesApi.js';
import { streamTorrentRemuxRoutes } from './streamTorrentRemuxApi.js';
import { knownIdsRoutes } from './knownIdsApi.js';
import { jiraApiRoutes } from './jiraApi.js';
import { sessionsApiRoutes } from './sessionsApi.js';
import type { UnfinishedChecker } from '../sessions/unfinished.js';
import { staticRoutes } from './static.js';

/**
 * DNS-rebinding guard for /mcp. The request URL (built from the Host header by the node adapter)
 * must name loopback, and a browser Origin, when present, must be a loopback origin too.
 * Claude Code sends no Origin header.
 */
export const loopbackOnly: MiddlewareHandler = async (c, next) => {
  if (!isLoopbackUrl(c.req.url)) {
    return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden host.' }, id: null }, 403);
  }
  const origin = c.req.header('origin');
  if (origin !== undefined && !isLoopbackUrl(origin)) {
    return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden origin.' }, id: null }, 403);
  }
  await next();
};

export interface CreateAppOptions {
  /** The brain behind POST /api/chat. Omitted: apiRoutes' default (the stub). */
  chat?: ChatBackend;
  /** OS hooks behind /api/capabilities and the reveal route. Omitted: the real WSL detection and spawn. */
  reveal?: RevealDeps;
  /** Session read model seams (host, live registry, settings, search) for /api/projects*, /api/sessions/* and the MCP session tools. Omitted: the real ones. */
  sessions?: SessionsReadOverrides;
  /** Resume/spawn into tmux, shared by POST /api/sessions/:nodeId/resume and the session_resume tool. Omitted: the real one. */
  sessionResume?: SessionResumer;
  /** The orch "unfinished" check behind the sessions read API. Omitted: swarm.py from config. */
  unfinished?: UnfinishedChecker;
  /** Seer's database for /api/adversary/* (tests). Omitted: the Seer connector from SEER_DIR. */
  adversarySeer?: ReadOnlySource;
}

/**
 * What POST /mcp hands the MCP server. `wallUrl` comes from `Config.port` (`NOTESD_PORT`), so the
 * instructions' Links paragraph names the port this daemon is configured for. Port 0 (tests: "any
 * free port", only known after listen) leaves it unset and the instructions fall back to 7317.
 * `sessions` is always set (building it does no I/O); `sessionOverrides` are test seams.
 * `extra.sessionResume` is passed in by createApp (shared with the resume route); mcpToolDeps never builds one.
 * `movies` is null while the movie library is off; building it does no I/O.
 * `directStream` is null while direct streaming or the movie library is off; building it does no I/O.
 */
export function mcpToolDeps(
  deps: AppDeps,
  sessionOverrides?: SessionsReadOverrides,
  extra: { sessionResume?: SessionResumer } = {},
): ToolDeps {
  const wallUrl = wallUrlForPort(deps.config.port);
  return {
    service: deps.service,
    dataDir: deps.config.dataDir,
    db: deps.db,
    imageEmbedder: deps.imageEmbedder ?? null,
    chatUploads: dbChatUploadSource(deps.db, deps.config.dataDir),
    sessions: sessionsReadDeps(deps, sessionOverrides),
    adversary: deps.adversary,
    movies: movieToolDeps(deps),
    streaming: deps.streaming ?? null,
    warp: deps.warp ?? null,
    directStream: directStreamToolDeps(deps),
    streamCache: streamCacheToolDeps(deps),
    streamDisk: deps.cacheShelf ?? null,
    streamHealth: streamHealthReader(deps),
    subtitleCheck: subtitleCheckToolDeps(deps),
    ...(wallUrl !== undefined ? { wallUrl } : {}),
    ...(extra.sessionResume !== undefined ? { sessionResume: extra.sessionResume } : {}),
  };
}

/**
 * The whole HTTP surface, mounted in this order (later phases fill the routers, never this file):
 * /health, /mcp, apiRoutes (P6), chatHistoryRoutes (chat history phase 7), imageRoutes (P5),
 * chatImageRoutes (pasted chat images), fileRoutes (note files), revealRoutes (iteration 7:
 * capabilities + reveal; note files add file and note reveal), captureRoutes (Claude Code `/n`
 * capture, loopback + X-Notes-Capture only), sessionHookRoutes (iteration 8 phase 5: SessionStart
 * and spawn hooks), sessionsApiRoutes (iteration 8 phase 7: projects, session graph, detail,
 * transcript, context, search, usage), knownIdsRoutes (which note, node and movie ids exist),
 * sessionResumeRoutes (project-session-graph phase 9:
 * resume/spawn into tmux, own Origin only), adversaryApiRoutes (seer-adversarial phase 5: the Seer
 * Adversarial read model, toggle and review-now), moviesApiRoutes and moviesPlayRoutes
 * (movies-library phases 4 and 5: library, user state, sync, playback), directStreamRoutes
 * (direct-streaming phase 3: play, the player's session, the pass-through, refresh),
 * streamEvidenceRoutes (stream bug reporting: the evidence log, page lines, snapshots), streamCacheRoutes (stream-cache phase 5: the stream cache), streamDownloadsRoutes (stream-downloads phase 4: the download queue the title page and direct_stream_cache fill), streamTorrentRoutes (torrent-stream-source phase 1: torrent downloads and their file route), streamTorrentCandidatesRoutes (a title's torrent candidates and the torrent blacklist), streamDiskRoutes (the Cache page: what this machine keeps on disk for streaming), streamHealthRoutes (stream-play-log phase 3: how stream plays went on this host), staticRoutes
 * (P6, last: it owns the SPA fallback; it reserves /api, so the order is for clarity).
 */
export function createApp(deps: AppDeps, options: CreateAppOptions = {}): Hono {
  const app = new Hono();
  const sessionResume = options.sessionResume ?? defaultSessionResumer(deps);
  const toolDeps = mcpToolDeps(deps, options.sessions, { sessionResume });

  app.get('/health', (c) => c.json({ ok: true, service: 'notesd' }));

  app.use('/mcp', loopbackOnly);
  app.post('/mcp', (c) => handleMcpRequest(c.req.raw, toolDeps));
  // Stateless server: no standalone SSE stream (GET) and no sessions to end (DELETE).
  app.on(['GET', 'DELETE'], '/mcp', (c) =>
    c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null }, 405, { Allow: 'POST' }),
  );

  app.route('/', apiRoutes(deps, { chat: options.chat }));
  app.route('/', chatHistoryRoutes(deps));
  app.route('/', imageRoutes(deps));
  app.route('/', chatImageRoutes(deps));
  app.route('/', fileRoutes(deps));
  app.route('/', revealRoutes(deps, { reveal: options.reveal }));
  app.route('/', captureRoutes(deps));
  app.route('/', sessionHookRoutes(deps));
  app.route('/', sessionsApiRoutes(deps, { ...options.sessions, unfinished: options.unfinished }));
  app.route('/', knownIdsRoutes(deps));
  app.route('/', jiraApiRoutes(deps, { resumer: sessionResume }));
  app.route('/', debugApiRoutes(deps));
  app.route('/', sessionResumeRoutes(deps, { resumer: sessionResume }));
  app.route('/', adversaryApiRoutes(deps, { seer: options.adversarySeer }));
  app.route('/', moviesApiRoutes(deps));
  app.route('/', moviesGuideRoutes(deps));
  app.route('/', moviesPlayRoutes(deps));
  app.route('/', sitePlayRoutes(deps));
  app.route('/', directStreamRoutes(deps));
  app.route('/', streamEvidenceRoutes(deps));
  app.route('/', streamCacheRoutes(deps));
  app.route('/', streamDownloadsRoutes(deps));
  app.route('/', streamCachePlayRoutes(deps));
  app.route('/', streamTorrentRoutes(deps));
  app.route('/', streamTorrentCandidatesRoutes(deps));
  app.route('/', streamDiskRoutes(deps));
  app.route('/', streamHealthRoutes(deps));
  app.route('/', streamReportRoutes(deps));
  app.route('/', streamTorrentCuesRoutes(deps));
  app.route('/', streamTorrentRemuxRoutes(deps));
  app.route('/', staticRoutes(deps));
  return app;
}
