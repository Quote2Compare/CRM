import { Router } from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth.js';
import { authorize, adminOnly } from '../middleware/rbac.js';
import validate from '../middleware/validate.js';
import {
  createUserValidation,
  updateUserValidation,
  listUsers,
  getUser,
  createUser,
  updateUser,
  deleteUser,
  listRoles,
  updateMyProfile,
  changePassword,
  updateAvatar,
  serveAvatar,
  avatarUpload,
  setPin,
} from '../controllers/user.controller.js';

const router = Router();

router.use(protect);

// ── Avatar serve (authenticated) ──────────────────────────────
router.get('/avatar/:filename', serveAvatar);

// ── My profile endpoints (any authenticated user) ─────────────
router.put('/me/profile', [
  body('firstName').optional().trim().notEmpty().withMessage('First name cannot be empty'),
  body('lastName').optional().trim().notEmpty().withMessage('Last name cannot be empty'),
  body('email').optional().isEmail().normalizeEmail().withMessage('Invalid email address'),
  body('phone').optional().isString(),
  body('country').optional().isString(),
], validate, updateMyProfile);

router.post('/me/change-password', [
  body('currentPassword').isString().notEmpty().withMessage('Current password is required'),
  body('newPassword').isString().isLength({ min: 6 }).withMessage('New password must be at least 6 characters'),
], validate, changePassword);

router.put('/me/pin', [
  body('pin').notEmpty().withMessage('PIN is required').matches(/^\d{4,6}$/).withMessage('PIN must be 4 to 6 digits'),
  body('currentPin').optional().isString(),
], validate, setPin);

router.post('/me/avatar', avatarUpload.single('avatar'), updateAvatar);

// ── Admin / list routes ────────────────────────────────────────
router.get('/roles/list', listRoles);
router.get('/', listUsers);
router.get('/:id', getUser);
router.post('/', adminOnly, createUserValidation, validate, createUser);
router.put('/:id', updateUserValidation, validate, updateUser);
router.delete('/:id', adminOnly, deleteUser);

export default router;
