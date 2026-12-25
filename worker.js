import {
  onRequestGet,
  onRequestPost,
  onRequestPut,
  onRequestDelete,
  onRequestOptions
} from './functions/api/tasks.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/tasks') {
      const context = { request, env, ctx, params: {}, data: {} };
      if (request.method === 'GET') return onRequestGet(context);
      if (request.method === 'POST') return onRequestPost(context);
      if (request.method === 'PUT') return onRequestPut(context);
      if (request.method === 'DELETE') return onRequestDelete(context);
      if (request.method === 'OPTIONS') return onRequestOptions(context);
      return new Response('Method not allowed', { status: 405 });
    }

    return env.ASSETS.fetch(request);
  }
};
