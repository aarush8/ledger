/**
 * Cloudflare Worker - IGDB API Proxy
 *
 * Proxies POST requests to the IGDB API and adds CORS headers.
 * The Twitch OAuth token is managed internally so the client
 * never needs to know the Twitch Client Secret.
 *
 * Env vars needed in Cloudflare Worker settings:
 * - TWITCH_CLIENT_ID
 * - TWITCH_CLIENT_SECRET
 */

const IGDB_BASE_URL = 'https://api.igdb.com/v4';

const ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://localhost:4173',
];

// In-memory token cache (persists as long as the worker instance is alive)
let cachedToken = null;
let tokenExpiry = 0;

function corsHeaders(origin) {
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

async function getTwitchToken(env) {
  if (cachedToken && Date.now() < tokenExpiry) {
    return cachedToken;
  }

  const response = await fetch('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.TWITCH_CLIENT_ID,
      client_secret: env.TWITCH_CLIENT_SECRET,
      grant_type: 'client_credentials'
    }).toString()
  });

  if (!response.ok) {
    throw new Error('Failed to get IGDB token from Twitch');
  }

  const data = await response.json();
  cachedToken = data.access_token;
  tokenExpiry = Date.now() + (data.expires_in * 1000) - 60000;
  return cachedToken;
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders(origin),
      });
    }

    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: corsHeaders(origin),
      });
    }

    if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) {
      return new Response(JSON.stringify({ error: 'Worker missing Twitch credentials' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
      });
    }

    const url = new URL(request.url);
    const igdbEndpoint = url.pathname === '/' ? '/games' : url.pathname;
    const igdbUrl = `${IGDB_BASE_URL}${igdbEndpoint}`;

    try {
      const token = await getTwitchToken(env);
      const body = await request.text();

      const igdbResponse = await fetch(igdbUrl, {
        method: 'POST',
        headers: {
          'Client-ID': env.TWITCH_CLIENT_ID,
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'text/plain',
        },
        body,
      });

      const responseBody = await igdbResponse.text();

      return new Response(responseBody, {
        status: igdbResponse.status,
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders(origin),
        },
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: 'Failed to proxy to IGDB', detail: error.message }), {
        status: 502,
        headers: {
          'Content-Type': 'application/json',
          ...corsHeaders(origin),
        },
      });
    }
  },
};
