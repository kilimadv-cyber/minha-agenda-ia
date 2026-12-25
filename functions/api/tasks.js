const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

const DAY_SLUGS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: JSON_HEADERS
  });
}

function normalizePriority(raw) {
  if (raw === '🔥' || raw === '⭐' || raw === '🐢') return raw;
  if (typeof raw === 'string') {
    const val = raw.toLowerCase();
    if (val.includes('🔥') || val.includes('urgent')) return '🔥';
    if (val.includes('🐢') || val.includes('esperar') || val.includes('later')) return '🐢';
  }
  return '⭐';
}

function normalizeDay(raw, fallback = DAY_SLUGS[new Date().getDay()]) {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'number' || /^\d+$/.test(String(raw).trim())) {
    const idx = Number(raw);
    if (Number.isInteger(idx) && idx >= 0 && idx <= 6) return DAY_SLUGS[idx];
  }
  const clean = String(raw)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/-feira$/, '');
  if (DAY_SLUGS.includes(clean)) return clean;
  return fallback;
}

function normalizeTime(raw, fallback = '09:00') {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : fallback;
}

function serializeTask(row) {
  return {
    id: row.id,
    title: row.title,
    time: row.time || '09:00',
    priority: normalizePriority(row.priority),
    day: normalizeDay(row.day, 'segunda'),
    done: Boolean(row.done),
    created_at: row.created_at
  };
}

function getDb(context) {
  if (!context?.env?.DB) {
    throw new Error('Binding D1 "DB" não encontrado. Configure o binding DB apontando para minha-agenda-db no Cloudflare Pages.');
  }
  return context.env.DB;
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'GET, POST, PUT, DELETE, OPTIONS'
    }
  });
}

// GET /api/tasks (suporta filtros opcionais ?day=segunda&done=0|1&priority=🔥)
export async function onRequestGet(context) {
  try {
    const db = getDb(context);
    const url = new URL(context.request.url);
    const dayParam = url.searchParams.get('day');
    const doneParam = url.searchParams.get('done');
    const prioParam = url.searchParams.get('priority') ?? url.searchParams.get('prio');

    const conditions = [];
    const params = [];

    if (dayParam !== null && dayParam !== '') {
      conditions.push('day = ?');
      params.push(normalizeDay(dayParam));
    }

    if (doneParam !== null && doneParam !== '') {
      const doneVal = doneParam === '1' || doneParam === 'true' ? 1 : 0;
      conditions.push('done = ?');
      params.push(doneVal);
    }

    if (prioParam !== null && prioParam !== '') {
      conditions.push('priority = ?');
      params.push(normalizePriority(prioParam));
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `
      SELECT id, title, time, priority, day, done, created_at
      FROM tasks
      ${whereClause}
      ORDER BY done ASC, time ASC, id ASC
    `;

    const stmt = params.length ? db.prepare(sql).bind(...params) : db.prepare(sql);
    const { results } = await stmt.all();

    return jsonResponse((results || []).map(serializeTask), 200);
  } catch (err) {
    return jsonResponse({ error: err.message || 'Erro ao listar tarefas.' }, 500);
  }
}

// POST /api/tasks
export async function onRequestPost(context) {
  try {
    const db = getDb(context);
    let body;
    try {
      body = await context.request.json();
    } catch {
      return jsonResponse({ error: 'JSON inválido no corpo da requisição.' }, 400);
    }

    const title = String(body.title ?? body.t ?? '').trim();
    if (!title) {
      return jsonResponse({ error: 'O campo "title" é obrigatório.' }, 400);
    }

    const time = normalizeTime(body.time ?? body.h, '09:00');
    const priority = normalizePriority(body.priority ?? body.prio ?? body.p);
    const day = normalizeDay(body.day);
    const done = body.done ? 1 : 0;

    const inserted = await db
      .prepare(`
        INSERT INTO tasks (title, time, priority, day, done)
        VALUES (?, ?, ?, ?, ?)
        RETURNING id, title, time, priority, day, done, created_at
      `)
      .bind(title, time, priority, day, done)
      .first();

    return jsonResponse(serializeTask(inserted), 201);
  } catch (err) {
    return jsonResponse({ error: err.message || 'Erro ao criar tarefa.' }, 500);
  }
}

// PUT /api/tasks (atualiza tarefa existente por id; aceita atualização completa ou parcial)
export async function onRequestPut(context) {
  try {
    const db = getDb(context);
    const url = new URL(context.request.url);
    let body;
    try {
      body = await context.request.json();
    } catch {
      return jsonResponse({ error: 'JSON inválido no corpo da requisição.' }, 400);
    }

    const rawId = body.id ?? url.searchParams.get('id');
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return jsonResponse({ error: 'O campo "id" numérico válido é obrigatório.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, title, time, priority, day, done FROM tasks WHERE id = ?')
      .bind(id)
      .first();

    if (!existing) {
      return jsonResponse({ error: 'Tarefa não encontrada.' }, 404);
    }

    const nextTitle = body.title !== undefined || body.t !== undefined
      ? String(body.title ?? body.t).trim()
      : existing.title;

    if (!nextTitle) {
      return jsonResponse({ error: 'O campo "title" não pode ficar vazio.' }, 400);
    }

    const nextTime = body.time !== undefined || body.h !== undefined
      ? normalizeTime(body.time ?? body.h, existing.time || '09:00')
      : (existing.time || '09:00');

    const nextPriority = body.priority !== undefined || body.prio !== undefined || body.p !== undefined
      ? normalizePriority(body.priority ?? body.prio ?? body.p)
      : normalizePriority(existing.priority);

    const nextDay = body.day !== undefined
      ? normalizeDay(body.day, existing.day || 'segunda')
      : normalizeDay(existing.day, 'segunda');

    const nextDone = body.done !== undefined
      ? (body.done ? 1 : 0)
      : existing.done;

    const updated = await db
      .prepare(`
        UPDATE tasks
        SET title = ?, time = ?, priority = ?, day = ?, done = ?
        WHERE id = ?
        RETURNING id, title, time, priority, day, done, created_at
      `)
      .bind(nextTitle, nextTime, nextPriority, nextDay, nextDone, id)
      .first();

    return jsonResponse(serializeTask(updated), 200);
  } catch (err) {
    return jsonResponse({ error: err.message || 'Erro ao atualizar tarefa.' }, 500);
  }
}

// DELETE /api/tasks?id=123 ou corpo { id: 123 } ou ?clearDone=1&day=segunda
export async function onRequestDelete(context) {
  try {
    const db = getDb(context);
    const url = new URL(context.request.url);
    const clearDone = url.searchParams.get('clearDone');

    if (clearDone === '1' || clearDone === 'true') {
      const dayParam = url.searchParams.get('day');
      if (dayParam !== null && dayParam !== '') {
        const info = await db
          .prepare('DELETE FROM tasks WHERE done = 1 AND day = ?')
          .bind(normalizeDay(dayParam))
          .run();
        return jsonResponse({ deleted: info.meta?.changes ?? 0 }, 200);
      }
      const info = await db.prepare('DELETE FROM tasks WHERE done = 1').run();
      return jsonResponse({ deleted: info.meta?.changes ?? 0 }, 200);
    }

    let rawId = url.searchParams.get('id');
    if (!rawId) {
      try {
        const body = await context.request.json();
        rawId = body?.id;
      } catch {
        // Sem corpo JSON
      }
    }

    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
      return jsonResponse({ error: 'Informe um "id" numérico válido via query (?id=) ou JSON.' }, 400);
    }

    const info = await db.prepare('DELETE FROM tasks WHERE id = ?').bind(id).run();
    if (!info.meta?.changes) {
      return jsonResponse({ error: 'Tarefa não encontrada.' }, 404);
    }

    return jsonResponse({ deleted: true, id }, 200);
  } catch (err) {
    return jsonResponse({ error: err.message || 'Erro ao excluir tarefa.' }, 500);
  }
}
