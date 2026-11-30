import { Router } from 'express';
import { z } from 'zod';
import { asyncH, ApiError } from '../middleware/errors.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ACCESS_LISTS } from '../lib/accessListRules.js';
import { listEntries, addEntry, removeEntry, searchRegularAccounts } from '../lib/accessLists.js';

const r = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_SHAPE = /^[^\s@,;()<>]+@[^\s@,;()<>]+\.[^\s@,;()<>]+$/;
const addSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(EMAIL_SHAPE, 'Enter a valid email address.'),
});

function listFrom(req) {
  if (!ACCESS_LISTS.includes(req.params.list)) throw new ApiError(404, 'This list was not found.');
  return req.params.list;
}

// Administrators only. Staff and guests never see these routes.
r.get('/admin/access-lists/search', authenticate, requireAdmin, asyncH(async (req, res) => {
  const term = typeof req.query.q === 'string' ? req.query.q : '';
  res.json(await searchRegularAccounts(term));
}));

r.get('/admin/access-lists/:list', authenticate, requireAdmin, asyncH(async (req, res) => {
  res.json(await listEntries(listFrom(req)));
}));

r.post('/admin/access-lists/:list', authenticate, requireAdmin, validate(addSchema), asyncH(async (req, res) => {
  res.status(201).json(await addEntry({ list: listFrom(req), email: req.body.email, actor: req.user }));
}));

r.delete('/admin/access-lists/:list/:id', authenticate, requireAdmin, asyncH(async (req, res) => {
  const id = String(req.params.id);
  if (!UUID_PATTERN.test(id)) throw new ApiError(404, 'This account is not on the list any more.');
  res.json(await removeEntry({ list: listFrom(req), id, actor: req.user }));
}));

export default r;
