import { Router, Request, Response } from 'express';
import { IssueCategoryMaster, seedIssueCategoryMaster } from '../../models/IssueCategoryMaster';
import { isDepartment } from '../../types/tasks';

const router = Router();

/** Optional task board fields: department (IT/ACC/CS or '' to clear) and code. Returns an error text when invalid. */
function taskFields(body: unknown): { department?: string | null; code?: string } | string {
  const b = (body ?? {}) as { department?: unknown; code?: unknown };
  const out: { department?: string | null; code?: string } = {};
  if (b.department !== undefined) {
    if (b.department !== '' && b.department !== null && !isDepartment(b.department)) return 'department must be IT, ACC or CS';
    out.department = isDepartment(b.department) ? b.department : null;
  }
  if (b.code !== undefined) out.code = String(b.code).trim().slice(0, 20);
  return out;
}

// GET /api/v1/issue-categories
router.get('/', async (_req: Request, res: Response) => {
  await seedIssueCategoryMaster();
  const categories = await IssueCategoryMaster.find().sort({ name: 1 }).lean();
  res.json(categories);
});

// POST /api/v1/issue-categories
router.post('/', async (req: Request, res: Response) => {
  const { name, description, keywords } = req.body as {
    name: string;
    description?: string;
    keywords?: string[];
  };

  if (!name?.trim()) {
    res.status(400).json({ error: 'name is required' });
    return;
  }

  const task = taskFields(req.body);
  if (typeof task === 'string') {
    res.status(400).json({ error: task });
    return;
  }

  const category = await IssueCategoryMaster.create({
    name: name.trim(),
    description,
    keywords: keywords ?? [],
    isActive: true,
    ...task,
  });

  res.status(201).json(category);
});

// PUT /api/v1/issue-categories/:id
router.put('/:id', async (req: Request, res: Response) => {
  const { name, description, keywords, isActive } = req.body as {
    name?: string;
    description?: string;
    keywords?: string[];
    isActive?: boolean;
  };

  const update: Record<string, unknown> = {};
  if (name !== undefined) update['name'] = name.trim();
  if (description !== undefined) update['description'] = description;
  if (keywords !== undefined) update['keywords'] = keywords;
  if (isActive !== undefined) update['isActive'] = isActive;
  const task = taskFields(req.body);
  if (typeof task === 'string') {
    res.status(400).json({ error: task });
    return;
  }
  Object.assign(update, task);

  const updated = await IssueCategoryMaster.findByIdAndUpdate(
    req.params['id'],
    { $set: update },
    { new: true }
  ).lean();

  if (!updated) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json(updated);
});

// DELETE /api/v1/issue-categories/:id (soft delete)
router.delete('/:id', async (req: Request, res: Response) => {
  const updated = await IssueCategoryMaster.findByIdAndUpdate(
    req.params['id'],
    { $set: { isActive: false } },
    { new: true }
  ).lean();

  if (!updated) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json({ ok: true });
});

export { router as issueCategoryRoutes };
