const postgres = require('postgres');

const ADMIN_PASSWORD = (process.env.ADMIN_PASSWORD || 'navidad2026').trim();
const VALID_TOWERS = [
  'Torre 1',
  'Torre 2',
  'Torre 3',
  'Torre 4',
  'Torre 5',
  'Torre 6',
  'Torre 7'
];
const REDIS_HASH_KEY = 'navidad_lomas_2026:registros';

// ============================================================================
// 1. DETECCIÓN AUTOMÁTICA DE BASE DE DATOS EN VERCEL (PRIORIDAD: NEON POSTGRES)
// ============================================================================
function getPostgresUrl() {
  const direct = (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.NEON_DATABASE_URL ||
    ''
  ).trim();
  if (direct) return direct;

  // Buscar cualquier variable con prefijo personalizado de Neon/Postgres en Vercel
  for (const [key, val] of Object.entries(process.env)) {
    const v = String(val || '').trim();
    if (
      (key.endsWith('_DATABASE_URL') || key.endsWith('_POSTGRES_URL')) &&
      /^postgres(ql)?:\/\//i.test(v)
    ) {
      return v;
    }
  }
  return '';
}

function sanitizePostgresUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    // Eliminar parámetros de URL que PgBouncer / postgres driver no aceptan como startup params
    parsed.searchParams.delete('channel_binding');
    parsed.searchParams.delete('pgbouncer');
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('sslnegotiation');
    return parsed.toString();
  } catch (_) {
    return rawUrl;
  }
}

function getRedisConfig() {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (url && token) return { url, token };
  return null;
}

function getActiveProvider() {
  if (getPostgresUrl()) return 'postgres';
  if (getRedisConfig()) return 'redis';
  return 'none';
}

let sqlClient = null;
let schemaReady = false;

function getSql(forceNew = false) {
  const rawUrl = getPostgresUrl();
  if (!rawUrl) return null;
  if (forceNew && sqlClient) {
    try { sqlClient.end({ timeout: 1 }).catch(() => {}); } catch (_) {}
    sqlClient = null;
    schemaReady = false;
  }
  if (!sqlClient) {
    const cleanUrl = sanitizePostgresUrl(rawUrl);
    const isLocal = /localhost|127\.0\.0\.1/.test(cleanUrl);
    sqlClient = postgres(cleanUrl, {
      ssl: isLocal ? false : 'require',
      max: 3,
      idle_timeout: 20,
      connect_timeout: 25,
      prepare: false
    });
  }
  return sqlClient;
}

async function withPostgresRetry(operation) {
  try {
    return await operation(getSql(false));
  } catch (firstErr) {
    // Si Neon estaba despertando de reposo (scale-to-zero), reconectar y reintentar
    await new Promise((r) => setTimeout(r, 600));
    return await operation(getSql(true));
  }
}

async function ensurePostgresSchema(sql) {
  if (schemaReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS registros_navidad_lomas (
      id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      edad TEXT NOT NULL DEFAULT '',
      torre TEXT NOT NULL,
      departamento TEXT NOT NULL,
      cuota_pagada BOOLEAN NOT NULL DEFAULT FALSE,
      bolsa_entregada BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TEXT NOT NULL
    )
  `;
  // Migraciones automáticas sin pérdida de datos si la tabla ya existía antes
  await sql`
    ALTER TABLE registros_navidad_lomas
    ADD COLUMN IF NOT EXISTS edad TEXT NOT NULL DEFAULT ''
  `;
  await sql`
    ALTER TABLE registros_navidad_lomas
    ADD COLUMN IF NOT EXISTS cuota_pagada BOOLEAN NOT NULL DEFAULT FALSE
  `;
  await sql`
    ALTER TABLE registros_navidad_lomas
    ADD COLUMN IF NOT EXISTS bolsa_entregada BOOLEAN NOT NULL DEFAULT FALSE
  `;
  await sql`
    CREATE INDEX IF NOT EXISTS idx_navidad_lomas_created
    ON registros_navidad_lomas (created_at DESC)
  `;
  schemaReady = true;
}

async function redisCommand(commandArray) {
  const cfg = getRedisConfig();
  if (!cfg) throw new Error('Redis no configurado');
  const resp = await fetch(`${cfg.url}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(commandArray)
  });
  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`Error Upstash/KV (${resp.status}): ${txt}`);
  }
  const data = await resp.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}

// ============================================================================
// 2. OPERACIONES CRUD UNIFICADAS (POSTGRESQL / UPSTASH REDIS)
// ============================================================================
async function listRecords(provider) {
  if (provider === 'postgres') {
    const rows = await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      return await sql`
        SELECT id, nombre, edad, torre, departamento, cuota_pagada, bolsa_entregada, created_at
        FROM registros_navidad_lomas
        ORDER BY created_at DESC
      `;
    });
    return rows.map((r) => ({
      id: r.id,
      nombre: r.nombre,
      edad: r.edad ?? '',
      torre: r.torre,
      departamento: r.departamento,
      cuotaPagada: Boolean(r.cuota_pagada),
      bolsaEntregada: Boolean(r.bolsa_entregada),
      createdAt: r.created_at
    }));
  }

  if (provider === 'redis') {
    const raw = await redisCommand(['HGETALL', REDIS_HASH_KEY]);
    const items = [];
    if (Array.isArray(raw)) {
      for (let i = 0; i < raw.length; i += 2) {
        try {
          const parsed = JSON.parse(raw[i + 1]);
          if (parsed && parsed.id) {
            items.push({
              ...parsed,
              cuotaPagada: Boolean(parsed.cuotaPagada),
              bolsaEntregada: Boolean(parsed.bolsaEntregada)
            });
          }
        } catch (_) {
          // Ignorar entradas corruptas
        }
      }
    } else if (raw && typeof raw === 'object') {
      for (const val of Object.values(raw)) {
        try {
          const parsed = typeof val === 'string' ? JSON.parse(val) : val;
          if (parsed && parsed.id) {
            items.push({
              ...parsed,
              cuotaPagada: Boolean(parsed.cuotaPagada),
              bolsaEntregada: Boolean(parsed.bolsaEntregada)
            });
          }
        } catch (_) {}
      }
    }
    items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return items;
  }

  return [];
}

async function createRecord(provider, record) {
  if (provider === 'postgres') {
    await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      await sql`
        INSERT INTO registros_navidad_lomas (id, nombre, edad, torre, departamento, cuota_pagada, bolsa_entregada, created_at)
        VALUES (${record.id}, ${record.nombre}, ${record.edad}, ${record.torre}, ${record.departamento}, ${Boolean(record.cuotaPagada)}, ${Boolean(record.bolsaEntregada)}, ${record.createdAt})
      `;
    });
    return record;
  }

  if (provider === 'redis') {
    await redisCommand(['HSET', REDIS_HASH_KEY, record.id, JSON.stringify(record)]);
    return record;
  }

  throw new Error('NO_CLOUD_DB');
}

async function togglePaymentRecord(provider, id, cuotaPagada) {
  const paidBool = Boolean(cuotaPagada);
  if (provider === 'postgres') {
    await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      await sql`
        UPDATE registros_navidad_lomas
        SET cuota_pagada = ${paidBool}
        WHERE id = ${id}
      `;
    });
    return { id, cuotaPagada: paidBool };
  }

  if (provider === 'redis') {
    const existingRaw = await redisCommand(['HGET', REDIS_HASH_KEY, id]);
    if (!existingRaw) throw new Error('Registro no encontrado');
    const parsed = JSON.parse(existingRaw);
    const updated = { ...parsed, cuotaPagada: paidBool };
    await redisCommand(['HSET', REDIS_HASH_KEY, id, JSON.stringify(updated)]);
    return updated;
  }

  throw new Error('NO_CLOUD_DB');
}

async function toggleDeliveryRecord(provider, id, bolsaEntregada) {
  const deliveredBool = Boolean(bolsaEntregada);
  if (provider === 'postgres') {
    await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      await sql`
        UPDATE registros_navidad_lomas
        SET bolsa_entregada = ${deliveredBool}
        WHERE id = ${id}
      `;
    });
    return { id, bolsaEntregada: deliveredBool };
  }

  if (provider === 'redis') {
    const existingRaw = await redisCommand(['HGET', REDIS_HASH_KEY, id]);
    if (!existingRaw) throw new Error('Registro no encontrado');
    const parsed = JSON.parse(existingRaw);
    const updated = { ...parsed, bolsaEntregada: deliveredBool };
    await redisCommand(['HSET', REDIS_HASH_KEY, id, JSON.stringify(updated)]);
    return updated;
  }

  throw new Error('NO_CLOUD_DB');
}

async function updateRecord(provider, record) {
  const paidBool = Boolean(record.cuotaPagada);
  const deliveredBool = Boolean(record.bolsaEntregada);
  if (provider === 'postgres') {
    await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      await sql`
        UPDATE registros_navidad_lomas
        SET nombre = ${record.nombre},
            edad = ${record.edad},
            torre = ${record.torre},
            departamento = ${record.departamento},
            cuota_pagada = ${paidBool},
            bolsa_entregada = ${deliveredBool}
        WHERE id = ${record.id}
      `;
    });
    return { ...record, cuotaPagada: paidBool, bolsaEntregada: deliveredBool };
  }

  if (provider === 'redis') {
    const existingRaw = await redisCommand(['HGET', REDIS_HASH_KEY, record.id]);
    let createdAt = new Date().toISOString();
    if (existingRaw) {
      try {
        const parsed = JSON.parse(existingRaw);
        if (parsed.createdAt) createdAt = parsed.createdAt;
      } catch (_) {}
    }
    const updated = { ...record, cuotaPagada: paidBool, bolsaEntregada: deliveredBool, createdAt };
    await redisCommand(['HSET', REDIS_HASH_KEY, record.id, JSON.stringify(updated)]);
    return updated;
  }

  throw new Error('NO_CLOUD_DB');
}

async function removeRecord(provider, id) {
  if (provider === 'postgres') {
    await withPostgresRetry(async (sql) => {
      await ensurePostgresSchema(sql);
      await sql`DELETE FROM registros_navidad_lomas WHERE id = ${id}`;
    });
    return true;
  }

  if (provider === 'redis') {
    await redisCommand(['HDEL', REDIS_HASH_KEY, id]);
    return true;
  }

  throw new Error('NO_CLOUD_DB');
}

// ============================================================================
// 3. UTILIDADES HTTP Y VALIDACIÓN
// ============================================================================
function cleanText(val, maxLen = 120) {
  return String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, maxLen);
}

async function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch (_) {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function isAdminAuthorized(req, bodyPassword) {
  const headerPass = String(req.headers['x-admin-password'] || '').trim();
  const candidate = headerPass || String(bodyPassword || '').trim();
  return candidate === ADMIN_PASSWORD;
}

// ============================================================================
// 4. HANDLER SERVERLESS DE VERCEL
// ============================================================================
module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const provider = getActiveProvider();
  const cloudConfigured = provider !== 'none';

  try {
    // 1) Consulta pública de estado o listado protegido para el Admin
    if (req.method === 'GET') {
      const action = String((req.query && req.query.action) || '').toLowerCase();

      if (action === 'status') {
        return res.status(200).json({
          ok: true,
          cloudConfigured,
          provider
        });
      }

      if (!isAdminAuthorized(req)) {
        return res.status(401).json({
          ok: false,
          error: 'Acceso no autorizado. Clave de administrador inválida.'
        });
      }

      if (!cloudConfigured) {
        return res.status(200).json({
          ok: true,
          cloudConfigured: false,
          provider: 'none',
          items: []
        });
      }

      const items = await listRecords(provider);
      return res.status(200).json({
        ok: true,
        cloudConfigured: true,
        provider,
        items
      });
    }

    // 2) Login de administrador o Nuevo registro de niño/a por vecino
    if (req.method === 'POST') {
      const body = await parseBody(req);

      if (body.action === 'login') {
        if (!isAdminAuthorized(req, body.password)) {
          return res.status(401).json({
            ok: false,
            error: 'Clave incorrecta. Inténtalo nuevamente.'
          });
        }
        return res.status(200).json({
          ok: true,
          authorized: true,
          cloudConfigured,
          provider
        });
      }

      // Registro público enviado por un vecino
      const nombre = cleanText(body.nombre, 120);
      const edadRaw = cleanText(body.edad, 20);
      const torre = cleanText(body.torre, 30);
      const departamento = cleanText(body.departamento, 30);

      if (!nombre || nombre.length < 2) {
        return res.status(400).json({
          ok: false,
          error: 'Por favor, ingresa el nombre completo del niño o niña.'
        });
      }
      const edadNum = Number(edadRaw);
      if (edadRaw === '' || !Number.isInteger(edadNum) || edadNum < 0 || edadNum > 18) {
        return res.status(400).json({
          ok: false,
          error: 'Por favor, ingresa una edad válida (de 0 a 18 años).'
        });
      }
      if (!VALID_TOWERS.includes(torre)) {
        return res.status(400).json({
          ok: false,
          error: 'Por favor, selecciona una torre válida (Torre 1 a Torre 7).'
        });
      }
      if (!departamento) {
        return res.status(400).json({
          ok: false,
          error: 'Por favor, ingresa el número de departamento.'
        });
      }

      if (!cloudConfigured) {
        return res.status(503).json({
          ok: false,
          code: 'NO_CLOUD_DB',
          error: 'Base de datos en la nube aún no conectada en Vercel Storage.'
        });
      }

      const record = {
        id: `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        nombre,
        edad: String(edadNum),
        torre,
        departamento,
        cuotaPagada: false,
        bolsaEntregada: false,
        createdAt: new Date().toISOString()
      };

      await createRecord(provider, record);
      return res.status(201).json({
        ok: true,
        cloudConfigured: true,
        provider,
        item: record
      });
    }

    // 3) Edición de registro, ticket de cuota o check de bolsa de dulces (solo Admin)
    if (req.method === 'PUT') {
      const body = await parseBody(req);
      if (!isAdminAuthorized(req, body.password)) {
        return res.status(401).json({
          ok: false,
          error: 'Acceso no autorizado.'
        });
      }

      if (!cloudConfigured) {
        return res.status(503).json({ ok: false, code: 'NO_CLOUD_DB' });
      }

      const id = cleanText(body.id, 80);

      // Cambio rápido de check de cuota pagada
      if (body.action === 'toggle_pago') {
        if (!id) {
          return res.status(400).json({ ok: false, error: 'Falta el ID del registro.' });
        }
        const toggled = await togglePaymentRecord(provider, id, Boolean(body.cuotaPagada));
        return res.status(200).json({ ok: true, item: toggled });
      }

      // Cambio rápido de check de entrega de bolsa de dulces
      if (body.action === 'toggle_entrega') {
        if (!id) {
          return res.status(400).json({ ok: false, error: 'Falta el ID del registro.' });
        }
        const toggled = await toggleDeliveryRecord(provider, id, Boolean(body.bolsaEntregada));
        return res.status(200).json({ ok: true, item: toggled });
      }

      const nombre = cleanText(body.nombre, 120);
      const edadRaw = cleanText(body.edad, 20);
      const torre = cleanText(body.torre, 30);
      const departamento = cleanText(body.departamento, 30);
      const cuotaPagada = Boolean(body.cuotaPagada);
      const bolsaEntregada = Boolean(body.bolsaEntregada);

      const edadNum = edadRaw === '' ? '' : Number(edadRaw);
      if (
        !id ||
        !nombre ||
        !VALID_TOWERS.includes(torre) ||
        !departamento ||
        (edadRaw !== '' && (!Number.isInteger(edadNum) || edadNum < 0 || edadNum > 18))
      ) {
        return res.status(400).json({
          ok: false,
          error: 'Datos incompletos o edad inválida para actualizar el registro.'
        });
      }

      const updated = await updateRecord(provider, {
        id,
        nombre,
        edad: edadRaw === '' ? '' : String(edadNum),
        torre,
        departamento,
        cuotaPagada,
        bolsaEntregada
      });
      return res.status(200).json({ ok: true, item: updated });
    }

    // 4) Eliminación de registro (solo Admin)
    if (req.method === 'DELETE') {
      const body = await parseBody(req);
      if (!isAdminAuthorized(req, body.password)) {
        return res.status(401).json({
          ok: false,
          error: 'Acceso no autorizado.'
        });
      }

      const id = cleanText((req.query && req.query.id) || body.id, 80);
      if (!id) {
        return res.status(400).json({
          ok: false,
          error: 'Falta el identificador del registro a eliminar.'
        });
      }

      if (!cloudConfigured) {
        return res.status(503).json({ ok: false, code: 'NO_CLOUD_DB' });
      }

      await removeRecord(provider, id);
      return res.status(200).json({ ok: true, deletedId: id });
    }

    res.setHeader('Allow', 'GET, POST, PUT, DELETE');
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  } catch (err) {
    console.error('Error en /api/registros:', err);
    return res.status(500).json({
      ok: false,
      error: 'Error interno en el servidor de registros.',
      detail: err && err.message ? err.message : 'Error desconocido'
    });
  }
};
