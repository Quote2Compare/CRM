import { Router } from 'express';
import { body, param } from 'express-validator';
import { protect } from '../middleware/auth.js';
import { authorize } from '../middleware/rbac.js';
import validate from '../middleware/validate.js';
import {
  createClientValidation,
  updateClientValidation,
  listClients,
  getClient,
  createClient,
  updateClient,
  assignClient,
  checkDuplicates,
  deleteClient,
  listClientEmailTemplates,
  sendClientEmail,
  listCancelledLapsedClients,
  reactivateClient,
} from '../controllers/client.controller.js';

const router = Router();
router.use(protect);

router.get('/', listClients);
router.get('/duplicates/check', checkDuplicates);
router.get('/cancelled-lapsed', listCancelledLapsedClients);
router.get('/:id', getClient);
router.get('/:id/email-templates', listClientEmailTemplates);
router.post('/:id/send-email', sendClientEmail);
router.post('/:id/reactivate', reactivateClient);
router.post('/', createClientValidation, validate, createClient);
router.put('/:id', updateClientValidation, validate, updateClient);
router.post('/:id/assign', authorize('admin'),
  [body('ownerProducerId').isMongoId().withMessage('A valid producer ID is required')],
  validate, assignClient);
router.delete('/:id', deleteClient);

export default router;
