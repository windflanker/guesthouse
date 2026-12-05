import { Router } from 'express';
import { requireRole } from '../middleware/auth.js';
import publicRoutes from './public.js';
import authRoutes from './auth.js';
import deskRoutes from './desk.js';
import adminRoutes from './admin.js';

const router = Router();

router.get('/health', (req, res) => res.json({ ok: true }));
router.use('/public', publicRoutes);
router.use('/auth', authRoutes);
router.use('/desk', requireRole('manager', 'allotment', 'admin'), deskRoutes);
// The allotment officer may read the dashboard figures and download them; everything else under /admin is admin only.
const dashboard = requireRole('allotment', 'admin'), adminOnly = requireRole('admin');
router.use('/admin', (req, res, next) => (req.method === 'GET' && ['/stats', '/export'].includes(req.path) ? dashboard : adminOnly)(req, res, next), adminRoutes);

export default router;
