import mongoose from 'mongoose';

const { Schema } = mongoose;

export const EVENT_TYPES = [
  'Meeting',
  'Call',
  'Follow-up',
  'Policy Review',
  'Client Visit',
  'Internal',
  'Renewal',
  'Other',
];

export const EVENT_STATUSES = ['Scheduled', 'Completed', 'Cancelled'];

const calendarEventSchema = new Schema(
  {
    eventId:     { type: String, unique: true, index: true },
    title:       { type: String, required: true, trim: true },
    eventType:   { type: String, enum: EVENT_TYPES, default: 'Meeting' },
    // Date + times stored as ISO strings for timezone simplicity
    date:        { type: Date, required: true, index: true },
    startTime:   { type: String, default: '' },   // "09:00"
    endTime:     { type: String, default: '' },   // "10:00"
    allDay:      { type: Boolean, default: false },
    // Location / link
    location:    { type: String, default: '' },
    meetingLink: { type: String, default: '' },
    description: { type: String, default: '' },
    // People
    assignedTo:  { type: Schema.Types.ObjectId, ref: 'User', index: true, default: null },
    participants: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    // Linked CRM records (optional)
    clientId:    { type: Schema.Types.ObjectId, ref: 'Client',  index: true, default: null },
    policyId:    { type: Schema.Types.ObjectId, ref: 'Policy',  index: true, default: null },
    leadId:      { type: Schema.Types.ObjectId, ref: 'Lead',    index: true, default: null },
    renewalId:   { type: Schema.Types.ObjectId, ref: 'Renewal', index: true, default: null },
    // Reminder (minutes before)
    reminderMinutes: { type: Number, default: 30 },
    reminderSent:    { type: Boolean, default: false },
    status:      { type: String, enum: EVENT_STATUSES, default: 'Scheduled', index: true },
    createdBy:   { type: Schema.Types.ObjectId, ref: 'User', required: true },
    color:       { type: String, default: '' }, // optional override
  },
  { timestamps: true }
);

calendarEventSchema.index({ date: 1, assignedTo: 1 });
calendarEventSchema.index({ date: 1, createdBy: 1 });

export default mongoose.model('CalendarEvent', calendarEventSchema);
