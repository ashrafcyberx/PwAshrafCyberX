import { PrismaClient } from '@prisma/client';

export interface PlayerCommentRecord {
  id: string;
  threadKey: string;
  type: string;
  parentId: string | null;
  author: string;
  text: string;
  createdAt: Date;
}

interface WhereFilter {
  id?: string;
  threadKey?: string;
  type?: string;
  parentId?: string | null | { in: string[] };
}

function createInMemoryMockDb() {
  const rows: PlayerCommentRecord[] = [];
  let seq = 1;

  const matches = (row: PlayerCommentRecord, where?: WhereFilter): boolean => {
    if (!where) return true;
    if (where.id !== undefined && row.id !== where.id) return false;
    if (where.threadKey !== undefined && row.threadKey !== where.threadKey) return false;
    if (where.type !== undefined && row.type !== where.type) return false;
    if (where.parentId !== undefined) {
      if (where.parentId === null) {
        if (row.parentId !== null) return false;
      } else if (typeof where.parentId === 'object' && 'in' in where.parentId) {
        if (!row.parentId || !where.parentId.in.includes(row.parentId)) return false;
      } else if (row.parentId !== where.parentId) {
        return false;
      }
    }
    return true;
  };

  const playerComment = {
    findMany: async (args?: { where?: WhereFilter; orderBy?: { createdAt?: 'asc' | 'desc' } }) => {
      const list = rows.filter((r) => matches(r, args?.where));
      const dir = args?.orderBy?.createdAt === 'desc' ? -1 : 1;
      return [...list].sort((a, b) => (a.createdAt.getTime() - b.createdAt.getTime()) * dir);
    },
    findFirst: async (args?: { where?: WhereFilter }) => {
      return rows.find((r) => matches(r, args?.where)) ?? null;
    },
    findUnique: async (args: { where: { id: string } }) => {
      return rows.find((r) => r.id === args.where.id) ?? null;
    },
    count: async (args?: { where?: WhereFilter }) => {
      return rows.filter((r) => matches(r, args?.where)).length;
    },
    create: async (args: {
      data: {
        threadKey: string;
        type?: string;
        parentId?: string | null;
        author?: string;
        text: string;
        createdAt?: Date;
      };
    }) => {
      const rec: PlayerCommentRecord = {
        id: `mem_${Date.now()}_${seq++}`,
        threadKey: args.data.threadKey,
        type: args.data.type ?? 'comment',
        parentId: args.data.parentId ?? null,
        author: args.data.author ?? 'Student',
        text: args.data.text,
        createdAt: args.data.createdAt ?? new Date(),
      };
      rows.push(rec);
      return rec;
    },
    update: async (args: { where: { id: string }; data: Partial<PlayerCommentRecord> }) => {
      const idx = rows.findIndex((r) => r.id === args.where.id);
      if (idx < 0) return null;
      rows[idx] = { ...rows[idx], ...args.data };
      return rows[idx];
    },
    delete: async (args: { where: { id: string } }) => {
      const idx = rows.findIndex((r) => r.id === args.where.id);
      if (idx < 0) return null;
      const [removed] = rows.splice(idx, 1);
      return removed;
    },
  };

  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    count: async () => 0,
    create: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
    update: async (d: { data?: Record<string, unknown> }) => d?.data ?? {},
    delete: async () => ({}),
  };

  return new Proxy(
    { playerComment },
    {
      get(target, prop) {
        if (prop in target) return target[prop as keyof typeof target];
        return noOp;
      },
    },
  ) as unknown as PrismaClient & { playerComment: typeof playerComment };
}

type DbClient = PrismaClient & {
  playerComment: ReturnType<typeof createInMemoryMockDb>['playerComment'];
};

const globalForPrisma = globalThis as unknown as {
  prisma: DbClient | undefined;
  prismaFallback: boolean | undefined;
};

function initDb(): DbClient {
  const mock = createInMemoryMockDb();
  const dbUrl = process.env.DATABASE_URL || '';
  if (!dbUrl.startsWith('file:')) {
    console.warn('[AI Studio] SQLite DATABASE_URL not configured — using in-memory mock DB');
    return mock;
  }

  let realClient: PrismaClient | null = null;
  try {
    realClient = new PrismaClient({ log: ['error'] });
  } catch {
    console.warn('[AI Studio] Database not connected — using in-memory mock DB');
    return mock;
  }

  // Wrap model delegates so any runtime query/initialization error falls back cleanly.
  return new Proxy(mock, {
    get(target, prop) {
      if (globalForPrisma.prismaFallback || !realClient) {
        return Reflect.get(target, prop);
      }
      const realProp = (realClient as unknown as Record<string | symbol, unknown>)[prop];
      const mockProp = Reflect.get(target, prop);
      if (realProp && typeof realProp === 'object') {
        return new Proxy(mockProp as object, {
          get(mTarget, method) {
            const realFn = (realProp as Record<string | symbol, unknown>)[method];
            const mockFn = Reflect.get(mTarget, method);
            if (typeof realFn !== 'function' || typeof mockFn !== 'function') {
              return mockFn;
            }
            return async (...args: unknown[]) => {
              if (globalForPrisma.prismaFallback) {
                return (mockFn as (...a: unknown[]) => Promise<unknown>)(...args);
              }
              try {
                return await (realFn as (...a: unknown[]) => Promise<unknown>).apply(realProp, args);
              } catch (err) {
                if (!globalForPrisma.prismaFallback) {
                  console.warn('[AI Studio] Prisma query failed — falling back to in-memory mock DB:', err);
                  globalForPrisma.prismaFallback = true;
                }
                return (mockFn as (...a: unknown[]) => Promise<unknown>)(...args);
              }
            };
          },
        });
      }
      return mockProp;
    },
  }) as DbClient;
}

export const db: DbClient = globalForPrisma.prisma ?? initDb();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;