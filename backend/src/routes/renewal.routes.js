import { Router } from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import validate from '../middleware/validate.js';
import {
  listRenewals,
  getRenewal,
  createRenewal,
  processRenewal,
  getRenewalStats,
  updateRenewal,
  runRenewalMigration,
  debugPolicies,
} from '../controllers/renewal.controller.js';

const router = Router();

router.use(protect);

router.get('/', listRenewals);
router.get('/stats', getRenewalStats);
router.get('/debug-policies', authorize('admin', 'manager'), debugPolicies);
router.post('/migrate', authorize('admin', 'manager'), runRenewalMigration);
router.get('/:id', getRenewal);
router.post('/', [body('policyId').isMongoId().withMessage('Policy ID is required'), body('notes').optional().isString()], validate, createRenewal);
router.post('/:id/process', [
  body('newPolicyId').optional().isMongoId(),
  body('newEffectiveDate').optional().isISO8601(),
  body('newExpiryDate').optional().isISO8601(),
  body('newPolicyNumber').optional().isString(),
], validate, processRenewal);
router.patch('/:id', [
  body('reminderSent').optional().isBoolean(),
  body('questionnaireSent').optional().isBoolean(),
  body('documentSent').optional().isBoolean(),
  body('notes').optional().isString(),
  body('cancellationReason').optional().isString(),
  body('lapseReason').optional().isString(),
], validate, updateRenewal);

export default router;
