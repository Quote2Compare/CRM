import { Router } from 'express';
import { body, query } from 'express-validator';
import rateLimit from 'express-rate-limit';
import validate from '../middleware/validate.js';
import {
  getPolicyTypes,
  getQuestions,
  getProducers,
  getEmailRecipients,
  submitPublicLead,
  sendPublicIntakeLink,
  verifyProducerPin,
} from '../controllers/publicLead.controller.js';

const router = Router();

// Strict rate limit — public endpoint, no auth required
const publicLeadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { message: 'Too many submissions. Please wait 15 minutes.' },
});

// GET /api/v1/public/lead/policy-types
router.get('/policy-types', getPolicyTypes);

// GET /api/v1/public/lead/questions?policyType=Auto+Insurance
router.get(
  '/questions',
  [query('policyType').notEmpty().withMessage('policyType is required')],
  validate,
  getQuestions
);

// GET /api/v1/public/lead/producers
router.get('/producers', getProducers);

// POST /api/v1/public/lead/verify-pin  (verify producer PIN before submitting lead)
router.post(
  '/verify-pin',
  rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { message: 'Too many PIN attempts. Please wait 15 minutes.' } }),
  [
    body('producerId').isMongoId().withMessage('Invalid producer'),
    body('pin').notEmpty().withMessage('PIN is required').matches(/^\d{4,6}$/).withMessage('PIN must be 4 to 6 digits'),
  ],
  validate,
  verifyProducerPin
);

// GET /api/v1/public/lead/email-recipients  (managers + admins for recipient picker)
router.get('/email-recipients', getEmailRecipients);

// POST /api/v1/public/lead/submit  (producer fills questionnaire themselves)
router.post(
  '/submit',
  publicLeadLimiter,
  [
    body('clientName').trim().notEmpty().withMessage('Business / Insured\'s Name is required'),
    body('contactPerson').optional({ nullable: true }).isString(),
    body('contactPersonLastName').optional({ nullable: true }).isString(),
    body('producerId').isMongoId().withMessage('Please select a producer'),
    body('insuranceType').notEmpty().withMessage('Insurance type is required'),
    body('email').optional({ nullable: true }).isEmail().normalizeEmail(),
    body('phone').optional().isString(),
    body('address').optional(),
    body('notes').optional().isString(),
    body('subType').optional().isString(),
    body('questionnaire').optional().isObject(),
    body('sendQuestionnaireEmail').optional().isBoolean(),
    body('additionalRecipients').optional().isArray(),
  ],
  validate,
  submitPublicLead
);

// POST /api/v1/public/lead/send-intake-link  (send questionnaire link to client)
router.post(
  '/send-intake-link',
  publicLeadLimiter,
  [
    body('clientName').trim().notEmpty().withMessage('Business / Insured\'s Name is required'),
    body('contactPerson').optional({ nullable: true }).isString(),
    body('contactPersonLastName').optional({ nullable: true }).isString(),
    body('producerId').isMongoId().withMessage('Please select a producer'),
    body('insuranceType').notEmpty().withMessage('Insurance type is required'),
    body('email').isEmail().normalizeEmail().withMessage('Valid client email is required'),
    body('phone').optional().isString(),
    body('street').optional().isString(),
    body('city').optional().isString(),
    body('province').optional().isString(),
    body('postalCode').optional().isString(),
    body('subType').optional().isString(),
    body('notes').optional().isString(),
  ],
  validate,
  sendPublicIntakeLink
);

export default router;
