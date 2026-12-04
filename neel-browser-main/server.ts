import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { PORT, WORKSPACE_ROOT } from './server/config.ts';
import {
  contentDispositionFor,
  fetchPublicDocument,
  fetchPublicDownload,
  parsePublicUrlSyntax,
  safeDownloadFilename,
} from './server/network.ts';
import { sanitizeAndInspectHtml } from './server/sanitizer.ts';
import { detectSearchEngineUrl, runPrivateSearch } from './server/search.ts';
import { type StrippedParamEntry, stripTrackingQueryParams } from './server/shield.ts';
import { handleYouTubeBrowse, isYouTubeHost } from './server/youtube.ts';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/browse', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Please provide a valid public http:// or https:// URL.' });
      return;
    }

    const shieldEnabled = req.query.shield !== '0';
    const cosmeticBlocking = req.query.cosmetic !== '0';
    const stripTrackingParams = req.query.stripParams !== '0';
    const httpsOnly = req.query.httpsOnly !== '0';
    const allowHttpFallback = req.query.allowHttpFallback === '1';
    const lowBandwidth = req.query.lowBandwidth === '1';

    try {
      const normalizedInput = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const originalParsed = parsePublicUrlSyntax(normalizedInput);

      const initialStrippedParams: StrippedParamEntry[] = [];

      const cleanedOriginal =
        shieldEnabled && stripTrackingParams
          ? stripTrackingQueryParams(originalParsed, 'request', initialStrippedParams)
          : originalParsed;

      const searchMatch = detectSearchEngineUrl(cleanedOriginal);
      if (searchMatch) {
        const searchData = await runPrivateSearch(
          searchMatch.query,
          searchMatch.label,
          searchMatch.engine || undefined,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          kind: 'search',
          title: `${searchMatch.query} — Search`,
          url: cleanedOriginal.toString(),
          hostname: cleanedOriginal.hostname,
          searchData,
          shieldReport: {
            blockedItems: shieldEnabled
              ? [
                  {
                    id: 'search-shield-1',
                    host: cleanedOriginal.hostname,
                    target: 'Search personalization cookies & ad trackers',
                    category: 'Analytics',
                    reason: 'Query routed through zero-cookie private search proxy',
                    estimatedBytes: 46000,
                  },
                ]
              : [],
            strippedParams: initialStrippedParams,
            strippedCookieHeaders: 0,
            cosmeticRulesInjected: 0,
            rawHtmlBytes: 0,
            cleanedHtmlBytes: Buffer.byteLength(JSON.stringify(searchData), 'utf8'),
            estimatedSavedBytes: shieldEnabled ? 46000 : 0,
            fetchDurationMs: searchData.durationMs,
            httpsSecure: true,
            upgradedFromHttp: originalParsed.protocol === 'http:' && httpsOnly,
            shieldPausedForSite: !shieldEnabled,
            finalUrl: cleanedOriginal.toString(),
          },
        });
        return;
      }

      let targetUrl = cleanedOriginal;
      let upgradedFromHttp = false;
      if (cleanedOriginal.protocol === 'http:' && httpsOnly && !allowHttpFallback) {
        const upgraded = new URL(cleanedOriginal.toString());
        if (upgraded.port === '80') upgraded.port = '';
        upgraded.protocol = 'https:';
        targetUrl = upgraded;
        upgradedFromHttp = true;
      }

      if (isYouTubeHost(targetUrl.hostname)) {
        const ytPayload = await handleYouTubeBrowse(
          targetUrl,
          upgradedFromHttp,
          shieldEnabled,
          initialStrippedParams,
        );
        res.setHeader('Cache-Control', 'no-store');
        res.json(ytPayload);
        return;
      }

      let fetched;
      try {
        fetched = await fetchPublicDocument(targetUrl.toString());
      } catch (fetchErr) {
        if (upgradedFromHttp) {
          res.status(426).json({
            httpsUpgradeFailed: true,
            originalHttpUrl: cleanedOriginal.toString(),
            attemptedHttpsUrl: targetUrl.toString(),
            error:
              fetchErr instanceof Error
                ? fetchErr.message
                : 'This site does not support a secure HTTPS connection.',
          });
          return;
        }
        throw fetchErr;
      }

      const payload = sanitizeAndInspectHtml({
        rawHtml: fetched.html,
        rawBuffer: fetched.rawBuffer,
        finalUrl: fetched.finalUrl,
        contentType: fetched.contentType,
        rawBytes: fetched.rawBytes,
        strippedCookieHeaders: fetched.strippedCookieHeaders,
        durationMs: fetched.durationMs,
        initialStrippedParams,
        shieldEnabled,
        cosmeticBlocking,
        stripTrackingParams,
        lowBandwidth,
        upgradedFromHttp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json(payload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to load this address through Neel Browser.';
      res.status(422).json({ error: message });
    }
  });

  app.get('/api/download', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const requestedName = typeof req.query.filename === 'string' ? req.query.filename.trim() : '';
    if (!rawUrl || rawUrl.length > 2048) {
      res.status(400).json({ error: 'Please provide a valid public http:// or https:// URL.' });
      return;
    }

    try {
      const normalizedInput = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const parsed = parsePublicUrlSyntax(normalizedInput);
      const result = await fetchPublicDownload(parsed.toString());

      let derivedName = '';
      try {
        derivedName = decodeURIComponent(
          new URL(result.finalUrl).pathname.split('/').filter(Boolean).pop() || '',
        );
      } catch {
        // Use the requested name or fallback below.
      }

      const fileName = safeDownloadFilename(requestedName || derivedName);
      res.status(200);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', result.contentType || 'application/octet-stream');
      res.setHeader('Content-Disposition', contentDispositionFor(fileName));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(result.buffer);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to download this file through Neel Browser.';
      res.status(502).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const HOST = process.env.HOST?.trim() || '127.0.0.1';
  const server = app.listen(PORT, HOST, () => {
    console.log(`Neel Browser server listening on http://${HOST}:${PORT}`);
  });

  const shutdown = (signal: string, exitCode: number) => {
    console.error(`Neel Browser shutting down (${signal})...`);
    const forceTimer = setTimeout(() => process.exit(exitCode), 3000);
    forceTimer.unref();
    server.close(() => process.exit(exitCode));
  };

  process.on('uncaughtException', (err) => {
    console.error('Fatal uncaughtException in Neel Browser server:', err);
    shutdown('uncaughtException', 1);
  });

  process.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection in Neel Browser server:', reason);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Neel Browser server:', err);
  process.exit(1);
});
