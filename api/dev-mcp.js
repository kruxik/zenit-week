// Vercel Node serverless function - dev only: where this checkout's MCP server is.
// A dev copy of the app (`vercel dev`, usually behind an ngrok tunnel) must
// install the agent server from the same checkout, not the published npm
// package, or the agent talks to an older server than the page it serves.
// The page asks here only on a site other than zenitweek.com; anywhere but
// `vercel dev` this answers 404, so production never reveals a path.
// `vercel dev` sets no VERCEL_ENV for functions; its region is always `dev1`.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

export default function handler(req, res) {
  const server = join(process.cwd(), 'mcp', 'server.js');
  if (process.env.VERCEL_REGION !== 'dev1' || req.method !== 'GET' || !existsSync(server)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ server });
}
