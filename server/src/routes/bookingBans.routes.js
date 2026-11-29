import { Router } from 'express';
import { z } from 'zod';
import { asyncH, ApiError } from '../middleware/errors.js';
import { authenticate, requireAdmin } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { listBookingStatus, addAdminStrike, banBooking, liftBooking } from '../lib/bookingBans.js';

const r = Router();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reasonSchema = z.object({
  reason: z.string().trim().min(3, 'Write the reason, at least 3 characters.').max(200),
});

function userIdFrom(req) {
  if (!UUID_PATTERN.test(String(req.params.userId))) throw new ApiError(404, 'Account not found.');
  return req.params.userId;
}

// Administrators only. Staff and guests never see these routes.
r.get('/admin/booking-bans', authenticate, requireAdmin, asyncH(async (_req, res) => {
  res.json(await listBookingStatus());
}));

r.post('/admin/booking-bans/:userId/strike', authenticate, requireAdmin, validate(reasonSchema), asyncH(async (req, res) => {
  res.json(await addAdminStrike({ userId: userIdFrom(req), reason: req.body.reason, actor: req.user }));
}));

r.post('/admin/booking-bans/:userId/ban', authenticate, requireAdmin, validate(reasonSchema), asyncH(async (req, res) => {
  res.json(await banBooking({ userId: userIdFrom(req), reason: req.body.reason, actor: req.user }));
}));

r.post('/admin/booking-bans/:userId/lift', authenticate, requireAdmin, asyncH(async (req, res) => {
  res.json(await liftBooking({ userId: userIdFrom(req), actor: req.user }));
}));

export default r;
