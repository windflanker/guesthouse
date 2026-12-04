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
router.use('/admin', requireRole('admin'), adminRoutes);

export default router;
