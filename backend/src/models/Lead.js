import mongoose from 'mongoose';

const { Schema } = mongoose;

export const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Info Gathered',
  'Quote Request Sent',
  'Quote Presented',
  'Abended',
  'Won',
  'Lost',
  'On Hold',
];

export const LEAD_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

const activitySchema = new Schema(
  {
    type: {
      type: String,
      enum: ['created', 'updated', 'status_change', 'note', 'call', 'email', 'follow_up', 'assignment', 'won', 'lost'],
      required: true,
    },
    note: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const leadSchema = new Schema(
  {
    leadId: { type: String, unique: true, index: true },
    clientId: { type: Schema.Types.ObjectId, ref: 'Client', index: true },
    clientName:    { type: String, required: true, trim: true },
    contactPerson: { type: String, trim: true, default: '' },
    contactPersonLastName: { type: String, trim: true, default: '' },
    email: { type: String, trim: true, lowercase: true, default: '' },
    phone: { type: String, trim: true, default: '' },
    insuranceType: { type: String, trim: true, default: '' },
    subType:       { type: String, trim: true, default: '' },
    street:        { type: String, trim: true, default: '' },
    city:          { type: String, trim: true, default: '' },
    province:      { type: String, trim: true, default: '' },
    postalCode:    { type: String, trim: true, default: '' },
    leadSource: { type: String, trim: true, default: '' },
    expectedPremium: { type: Number, default: 0 },
    currency: { type: String, default: 'USD', trim: true },
    priority: { type: String, enum: LEAD_PRIORITIES, default: 'Medium' },
    leadStatus: { type: String, enum: LEAD_STATUSES, default: 'New', index: true },
    nextFollowUpDate: { type: Date, default: null },
    assignedProducer: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    ownerProducerId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
    notes: { type: String, default: '' },
    // duplicate-policy protection: once a lead is Won a policy registration is triggered
    wonAt: { type: Date, default: null },
    lostAt: { type: Date, default: null },
    policyRegistered: { type: Boolean, default: false },
    isArchived:       { type: Boolean, default: false, index: true },
    // Extra fields
    referredBy: { type: String, trim: true, default: '' }, // who referred this lead
    // Won/Lost checklist + quotes (saved when lead is marked Won or Lost)
    quotes: [{
      insurer:  { type: String, default: '' },
      premium:  { type: Number, default: 0 },
      currency: { type: String, default: 'CAD' },
      remarks:  { type: String, default: '' },
      _id: false,
    }],
    checklist: { type: Object, default: {} },   // { app_risk: { status, reason }, ... }
    lossReason: { type: String, default: '' },
    activities: [activitySchema],
  },
  { timestamps: true }
);

leadSchema.index({ leadStatus: 1, assignedProducer: 1 });
leadSchema.index({ clientName: 'text', email: 'text', insuranceType: 'text' });

export default mongoose.model('Lead', leadSchema);
