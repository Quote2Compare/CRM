import mongoose from 'mongoose';

const { Schema } = mongoose;

// 'Done' kept for backward compat with existing records; 'Renewed' is the new terminal success state
export const RENEWAL_STATUSES = ['Pending', 'In Progress', 'Renewed', 'Done', 'Lapsed', 'Cancelled'];

const reminderSchema = new Schema(
  {
    daysBeforeExpiry: { type: Number, required: true },
    reminderDate: { type: Date, required: true },
    sent: { type: Boolean, default: false },
    sentAt: { type: Date, default: null },
  },
  { _id: false }
);

const renewalSchema = new Schema(
  {
    renewalNumber: { type: String, unique: true, index: true },
    originalPolicyId: { type: Schema.Types.ObjectId, ref: 'Policy', required: true, index: true },
    newPolicyId: { type: Schema.Types.ObjectId, ref: 'Policy', default: null },
    clientId: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
    producerId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    expiryDate: { type: Date, required: true, index: true },
    status: { type: String, enum: RENEWAL_STATUSES, default: 'Pending', index: true },
    reminders: [reminderSchema],
    notes: { type: String, default: '' },
    // User-triggered reminder actions (replaces manual reminder dots)
    reminderSent: { type: Boolean, default: false },
    reminderSentAt: { type: Date, default: null },
    questionnaireSent: { type: Boolean, default: false },
    questionnaireSentAt: { type: Date, default: null },
    documentSent: { type: Boolean, default: false },
    documentSentAt: { type: Date, default: null },
    // Populated when renewal is processed
    newEffectiveDate: { type: Date, default: null },
    newExpiryDate: { type: Date, default: null },
    // Reason captured when status is Lapsed or Cancelled
    cancellationReason: { type: String, default: '' },
    lapseReason: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

export const REMINDER_SCHEDULE = [90, 60, 30, 15, 7];

export default mongoose.model('Renewal', renewalSchema);
