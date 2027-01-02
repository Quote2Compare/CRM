import { Router } from 'express';
import { body } from 'express-validator';
import { protect } from '../middleware/auth.js';
import validate from '../middleware/validate.js';
import {
  getCalendarFeed,
  listEvents,
  getEvent,
  createEvent,
  updateEvent,
  deleteEvent,
  getTodaySummary,
} from '../controllers/calendar.controller.js';

const router = Router();
router.use(protect);

router.get('/feed',        getCalendarFeed);
router.get('/today',       getTodaySummary);
router.get('/events',      listEvents);
router.get('/events/:id',  getEvent);

router.post('/events', [
  body('title').notEmpty().withMessage('Title is required'),
  body('date').isISO8601().withMessage('Valid date is required'),
  body('eventType').optional().isString(),
  body('startTime').optional().isString(),
  body('endTime').optional().isString(),
  body('assignedTo').optional().isMongoId(),
  body('clientId').optional().isMongoId(),
  body('policyId').optional().isMongoId(),
  body('reminderMinutes').optional().isNumeric(),
], validate, createEvent);

router.put('/events/:id', [
  body('title').optional().isString(),
  body('date').optional().isISO8601(),
  body('eventType').optional().isString(),
  body('status').optional().isString(),
  body('assignedTo').optional().isMongoId(),
], validate, updateEvent);

router.delete('/events/:id', deleteEvent);

export default router;
