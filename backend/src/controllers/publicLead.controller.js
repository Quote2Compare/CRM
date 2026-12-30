import { body } from 'express-validator';
import crypto from 'crypto';
import Lead from '../models/Lead.js';
import User from '../models/User.js';
import IntakeToken from '../models/IntakeToken.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { badRequest } from '../utils/errors.js';
import validate from '../middleware/validate.js';
import { ids } from '../utils/idGenerator.js';
import { sendRawEmail } from '../services/emailService.js';
import { config } from '../config/env.js';

/* â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
   POLICY QUESTIONNAIRE DEFINITIONS
   Section 2 questions are NEVER stored in the database.
   They are rendered per insurance type and emailed directly.
â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
export const POLICY_TYPES = {
  'Auto Insurance': {
    subtypes: ['Personal Auto', 'Commercial Auto'],
    questions: [
      // ── Driver 1 ─────────────────────────────────────────────
      { section: 'Driver 1', key: 'effectiveDate',   label: 'Effective Date *',                                  type: 'date',   required: true },
      { section: 'Driver 1', key: 'coverageType',    label: 'Coverage Type *',                                   type: 'select', required: true, options: ['Auto Only', 'Auto & Home (Multi-Policy Discount)'] },
      { section: 'Driver 1', key: 'consentMVR',      label: 'Consent to Pull Auto Plus / MVR *',                 type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'dob',             label: 'Date of Birth *',                                   type: 'date',   required: true },
      { section: 'Driver 1', key: 'vin',             label: 'VIN Number * (17 characters)',                      type: 'text',   required: true, validate: 'vin' },
      { section: 'Driver 1', key: 'registeredOwner', label: 'Registered Owner of the Car *',                     type: 'text',   required: true },
      { section: 'Driver 1', key: 'parkingType',     label: 'Parking Type *',                                    type: 'select', required: true, options: ['Garage', 'Driveway', 'Parking Lot', 'Underground'] },
      { section: 'Driver 1', key: 'purchaseType',    label: 'Purchase Type *',                                   type: 'select', required: true, options: ['New', 'Used'] },
      { section: 'Driver 1', key: 'purchaseDate',    label: 'Purchase Date *',                                   type: 'date',   required: true },
      { section: 'Driver 1', key: 'kmAtPurchase',    label: 'KM at Purchase *',                                  type: 'number', required: true },
      { section: 'Driver 1', key: 'financed',        label: 'Vehicle Financed or Leased? *',                     type: 'select', required: true, options: ['Financed', 'Leased', 'Owned'] },
      { section: 'Driver 1', key: 'liability',       label: 'Liability *',                                       type: 'select', required: true, options: ['$1M', '$2M (Recommended)'] },
      { section: 'Driver 1', key: 'deductible',      label: 'Deductible',                                        type: 'text' },
      { section: 'Driver 1', key: 'annualKm',        label: 'Annual KM *',                                       type: 'number', required: true },
      { section: 'Driver 1', key: 'usage',           label: 'Usage *',                                           type: 'select', required: true, options: ['Commute', 'Pleasure', 'Business Use'] },
      { section: 'Driver 1', key: 'dailyKm',         label: 'Daily KM (if Commute)',                             type: 'number', showIf: { key: 'usage', value: 'Commute' } },
      { section: 'Driver 1', key: 'businessUse',     label: 'Business Use / UBER / Delivery? *',                 type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'winterTire',      label: 'Winter Tires? *',                                   type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'licenseNumber',   label: 'Driver License Number *',                           type: 'text',   required: true, validate: 'canadianLicense' },
      { section: 'Driver 1', key: 'g1Date',          label: 'G1 Date * (If Out of Province, provide first license date)', type: 'date', required: true },
      { section: 'Driver 1', key: 'g2Date',          label: 'G2 Date * (If Fast Tracked, provide G Date)',       type: 'date',   required: true },
      { section: 'Driver 1', key: 'gDate',           label: 'G Date *',                                          type: 'date',   required: true },
      { section: 'Driver 1', key: 'outOfProvince',   label: 'Out of Province? *',                                type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'outOfProvinceExp',label: 'Out of Province Experience? *',                     type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'firstInsuranceDate', label: 'First Insurance Date * (USA & Canada)',          type: 'date',   required: true },
      { section: 'Driver 1', key: 'claims',          label: 'Any Claims? *',                                     type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'tickets',         label: 'Any Tickets / Convictions? *',                      type: 'select', required: true, options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'maritalStatus',   label: 'Marital Status',                                    type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'] },
      { section: 'Driver 1', key: 'otherDriver',     label: 'Any Other Licensed Driver in Household? *',         type: 'select', required: true, options: ['Yes', 'No'] },
      // ── Driver 2 (shown when otherDriver = Yes) ────────────
      { section: 'Driver 2', key: 'd2Name',          label: 'Driver 2 Name *',                             type: 'text',   required: true, showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2Dob',           label: 'Date of Birth *',                             type: 'date',   required: true, showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2ConsentMVR',    label: 'Consent to Pull Auto Plus / MVR *',           type: 'select', required: true, options: ['Yes', 'No'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2Vin',           label: 'VIN Number (if 2nd car)',                     type: 'text',   showIf: { key: 'otherDriver', value: 'Yes' }, validate: 'vin' },
      { section: 'Driver 2', key: 'd2LicenseNumber', label: 'Driver License Number *',                     type: 'text',   required: true, showIf: { key: 'otherDriver', value: 'Yes' }, validate: 'canadianLicense' },
      { section: 'Driver 2', key: 'd2G1Date',        label: 'G1 Date (If Out of Province, provide first license date)', type: 'date', showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2G2Date',        label: 'G2 Date (If Fast Tracked, provide G Date)',   type: 'date',   showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2GDate',         label: 'G Date',                                      type: 'date',   showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2OutOfProvince', label: 'Out of Province?',                            type: 'select', options: ['Yes', 'No'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2OutOfProvinceExp', label: 'Out of Province Experience?',              type: 'select', options: ['Yes', 'No'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2Usage',         label: 'Usage',                                       type: 'select', options: ['Commute', 'Pleasure', 'Business Use'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2DailyKm',       label: 'Daily KM (if Commute)',                       type: 'number', showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2FirstInsuranceDate', label: 'First Insurance Date (USA & Canada)',    type: 'date',   showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2Claims',        label: 'Any Claims?',                                 type: 'select', options: ['Yes', 'No'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2Tickets',       label: 'Any Tickets / Convictions?',                  type: 'select', options: ['Yes', 'No'], showIf: { key: 'otherDriver', value: 'Yes' } },
      { section: 'Driver 2', key: 'd2MaritalStatus', label: 'Marital Status',                              type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'], showIf: { key: 'otherDriver', value: 'Yes' } },
    ],
  },

  'Home Insurance': {
    subtypes: ['Homeowner', 'Tenant', 'Condo', 'Residential'],
    questions: [
      { section: 'General', key: 'dob', label: 'Date of Birth', type: 'date' },
      { section: 'General', key: 'smoker', label: 'Smoker?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'occupation', label: 'Occupation', type: 'text' },
      { section: 'General', key: 'altPhone', label: 'Alternate Phone', type: 'text' },
      { section: 'General', key: 'insuredLocation', label: 'Insured Location', type: 'text' },
      { section: 'General', key: 'postalCode', label: 'Postal Code', type: 'text' },
      { section: 'General', key: 'at5Years', label: 'Lived at current address less than 5 years?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'priorPostalCode', label: 'Prior Postal Code (if applicable)', type: 'text' },
      { section: 'General', key: 'previousInsurer', label: 'Previous Insurance Company', type: 'text' },
      { section: 'General', key: 'cancelledRefused', label: 'Insurance cancelled/refused in last 5 years?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'fraudConviction', label: 'Convicted of insurance fraud?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'losses5yr', label: 'Any losses in past 5 years?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'businessOnPremises', label: 'Business on premises?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'oilHeat', label: 'Oil Heat?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'policyType', label: 'Policy Type', type: 'select', options: ['Homeowner', 'Residential', 'Tenant', 'Condo'] },
      { section: 'General', key: 'coverage', label: 'Coverage', type: 'select', options: ['Classic', 'Classic Plus', 'Prestige', 'Prestige Plus'] },
      { section: 'General', key: 'renewalDate', label: 'Renewal / Closing Date', type: 'date' },
      { section: 'Building Details', key: 'yearBuilt', label: 'Year Built', type: 'number' },
      { section: 'Building Details', key: 'totalArea', label: 'Total Living Area (sq ft)', type: 'number' },
      { section: 'Building Details', key: 'style', label: 'Style', type: 'select', options: ['1 Story', 'Bi-level', '2 Story'] },
      { section: 'Building Details', key: 'detachedType', label: 'Detached / Semi / Town / Apartment', type: 'text' },
      { section: 'Building Details', key: 'basementFinished', label: 'Basement Finished (%)', type: 'number' },
      { section: 'Building Details', key: 'homeMaterial', label: 'Home Material', type: 'select', options: ['Brick', 'Vinyl', 'Wood'] },
      { section: 'Building Details', key: 'garage', label: 'Garage', type: 'select', options: ['None', '1 Car Built-in', '1 Car Attached', '1 Car Detached', '2 Car Built-in', '2 Car Attached', '2 Car Detached'] },
      { section: 'Building Details', key: 'electrical', label: 'Electrical (amps)', type: 'select', options: ['100 amp breaker', '200 amp breaker', '100 amp fuses', '200 amp fuses'] },
      { section: 'Building Details', key: 'bathrooms', label: '# of Bathrooms', type: 'number' },
      { section: 'Building Details', key: 'fireplaces', label: '# of Fireplaces', type: 'text' },
      { section: 'Building Details', key: 'roofUpdate', label: 'Roof Update Year', type: 'number' },
      { section: 'Building Details', key: 'electricalUpdate', label: 'Electrical Update Year', type: 'number' },
      { section: 'Building Details', key: 'plumbingUpdate', label: 'Plumbing Update Year', type: 'number' },
      { section: 'Building Details', key: 'heatingUpdate', label: 'Heating Update Year', type: 'number' },
      { section: 'Building Details', key: 'alarmSystem', label: 'Alarm System', type: 'text' },
      { section: 'Building Details', key: 'sumpPump', label: 'Sump Pump?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'mortgage', label: 'Mortgage on Home?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'mortgageHolder', label: 'Who holds mortgage?', type: 'text' },
    ],
  },

  'Commercial Insurance': {
    subtypes: ['General Liability', 'Property', 'Restaurant / Cafe', 'Snow Removal', 'Commercial General', 'Vacant Land', 'Trades & Contractors'],
    questions: [
      { section: 'General', key: 'businessName', label: 'Business / Applicant Name', type: 'text' },
      { section: 'General', key: 'mailingAddress', label: 'Mailing Address', type: 'text' },
      { section: 'General', key: 'effectiveDate', label: 'Effective Date', type: 'date' },
      { section: 'General', key: 'expiryDate', label: 'Expiry Date', type: 'date' },
      { section: 'General', key: 'inBusinessSince', label: 'In Business Since', type: 'date' },
      { section: 'General', key: 'annualRevenue', label: 'Annual Gross Revenue ($)', type: 'number' },
      { section: 'General', key: 'subContracted', label: 'Sub-contracted (%)', type: 'number' },
      { section: 'General', key: 'canadianPct', label: 'Canadian (%)', type: 'number' },
      { section: 'General', key: 'usPct', label: 'US (%)', type: 'number' },
      { section: 'General', key: 'foreignPct', label: 'Foreign (%)', type: 'number' },
      { section: 'General', key: 'internetPct', label: 'Internet (%)', type: 'number' },
      { section: 'General', key: 'cancelledBefore', label: 'Insurer cancelled/declined in past 5 years?', type: 'select', options: ['Yes', 'No'] },
      { section: 'General', key: 'losses5yr', label: 'Losses in last 5 years?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Operations', key: 'descriptionOfOps', label: 'Description of Operations', type: 'textarea' },
      { section: 'Operations', key: 'yearsInBusiness', label: 'Years in Business at this location', type: 'number' },
      { section: 'Operations', key: 'numEmployees', label: 'Number of Employees', type: 'number' },
      { section: 'Operations', key: 'hoursOfOps', label: 'Hours of Operations', type: 'text' },
      { section: 'Building', key: 'riskAddress', label: 'Risk / Location Address', type: 'text' },
      { section: 'Building', key: 'yearBuilt', label: 'Year Built', type: 'number' },
      { section: 'Building', key: 'totalArea', label: 'Total Area (sq ft)', type: 'number' },
      { section: 'Building', key: 'constructionWalls', label: 'Construction - Walls', type: 'text' },
      { section: 'Building', key: 'constructionRoof', label: 'Construction - Roof', type: 'text' },
      { section: 'Building', key: 'electricalSystem', label: 'Electrical System', type: 'text' },
      { section: 'Building', key: 'heating', label: 'Heating', type: 'text' },
      { section: 'Building', key: 'sprinkler', label: 'Sprinkler System?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Building', key: 'burglarAlarm', label: 'Burglar Alarm', type: 'select', options: ['Monitored', 'Local', 'None'] },
      { section: 'Coverage', key: 'liability', label: 'Commercial General Liability Limit', type: 'select', options: ['$1,000,000', '$2,000,000', '$3,000,000', '$5,000,000'] },
      { section: 'Coverage', key: 'propertyBuilding', label: 'Property - Building ($)', type: 'number' },
      { section: 'Coverage', key: 'propertyEquipment', label: 'Property - Equipment ($)', type: 'number' },
      { section: 'Coverage', key: 'propertyStock', label: 'Property - Stock ($)', type: 'number' },
    ],
  },

  'Life Insurance': {
    subtypes: ['Term Life', 'Whole Life', 'Universal Life', 'Critical Illness', 'Disability'],
    questions: [
      { section: 'Personal', key: 'dob', label: 'Date of Birth', type: 'date' },
      { section: 'Personal', key: 'gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other'] },
      { section: 'Personal', key: 'smoker', label: 'Smoker?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Personal', key: 'occupation', label: 'Occupation', type: 'text' },
      { section: 'Personal', key: 'healthConditions', label: 'Any pre-existing health conditions?', type: 'textarea' },
      { section: 'Coverage', key: 'coverageAmount', label: 'Coverage Amount Required ($)', type: 'number' },
      { section: 'Coverage', key: 'coverageTerm', label: 'Coverage Term (years)', type: 'number' },
      { section: 'Coverage', key: 'beneficiary', label: 'Beneficiary Name', type: 'text' },
    ],
  },

  'Travel Insurance': {
    subtypes: ['Single Trip', 'Multi-Trip Annual', 'Visitor to Canada', 'Super Visa'],
    questions: [
      { section: 'Travel', key: 'dob', label: 'Date of Birth', type: 'date' },
      { section: 'Travel', key: 'destination', label: 'Destination Country / Region', type: 'text' },
      { section: 'Travel', key: 'departureDate', label: 'Departure Date', type: 'date' },
      { section: 'Travel', key: 'returnDate', label: 'Return Date', type: 'date' },
      { section: 'Travel', key: 'tripCost', label: 'Total Trip Cost ($)', type: 'number' },
      { section: 'Travel', key: 'preExisting', label: 'Pre-existing medical conditions?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Travel', key: 'travelPurpose', label: 'Purpose of Travel', type: 'select', options: ['Leisure', 'Business', 'Education', 'Medical', 'Visit Family'] },
    ],
  },
};

// GET /api/v1/public/lead/email-recipients
// Returns ALL users (admins + managers + producers) for recipient selection
export const getEmailRecipients = asyncHandler(async (req, res) => {
  const [managers, admins, producers] = await Promise.all([
    User.find({ role: 'manager',  isActive: true }).select('firstName lastName email role'),
    User.find({ role: 'admin',    isActive: true }).select('firstName lastName email role'),
    User.find({ role: 'producer', isActive: true }).select('firstName lastName email role'),
  ]);
  res.json({ managers, admins, producers });
});

// GET /api/v1/public/lead/policy-types
export const getPolicyTypes = asyncHandler(async (req, res) => {
  const summary = Object.entries(POLICY_TYPES).map(([type, cfg]) => ({
    type,
    subtypes: cfg.subtypes,
    questionCount: cfg.questions.length,
  }));
  res.json({ policyTypes: summary });
});

// GET /api/v1/public/lead/questions?policyType=Auto+Insurance
export const getQuestions = asyncHandler(async (req, res) => {
  const { policyType } = req.query;
  const cfg = POLICY_TYPES[policyType];
  if (!cfg) throw badRequest(`Unknown policy type: ${policyType}`);
  res.json({
    policyType,
    subtypes: cfg.subtypes,
    questions: cfg.questions,
  });
});

// GET /api/v1/public/lead/producers - list active producers for dropdown
export const getProducers = asyncHandler(async (req, res) => {
  const producers = await User.find({ role: 'producer', isActive: true })
    .select('firstName lastName email')
    .lean();
  res.json({ producers });
});

// POST /api/v1/public/lead/submit
// Section 1: saved to DB as a new Lead
// Section 2: emailed directly to selected recipients - NEVER stored
export const submitPublicLead = asyncHandler(async (req, res) => {
  const {
    // Section 1 - DB fields
    producerId,
    clientName,
    contactPerson,
    contactPersonLastName,
    email,
    phone,
    address,
    insuranceType,
    subType,
    leadSource,
    notes,
    // Section 2 - email-only questionnaire
    questionnaire,
    sendQuestionnaireEmail,
    additionalRecipients,
  } = req.body;

  if (!clientName) throw badRequest('Business / Insured\'s Name is required');
  if (!producerId) throw badRequest('Please select a producer');
  if (!insuranceType) throw badRequest('Insurance type is required');

  // Verify producer exists
  const producer = await User.findById(producerId).select('firstName lastName email');
  if (!producer) throw badRequest('Selected producer not found');

  // â”€â”€ Section 1: Save lead to DB â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const lead = await Lead.create({
    leadId: await ids.lead(),
    clientName: clientName.trim(),
    email: email?.trim() || '',
    phone: phone?.trim() || '',
    contactPerson: contactPerson || '',
    contactPersonLastName: contactPersonLastName || '',
    insuranceType,
    leadSource: leadSource || 'Website',
    expectedPremium: 0,
    currency: 'CAD',
    priority: 'Medium',
    leadStatus: 'New',
    assignedProducer: producerId,
    createdBy: producerId,
    ownerProducerId: producerId,
    notes: notes || '',
    activities: [{
      type: 'created',
      note: `Public lead submitted - ${insuranceType}${subType ? ` / ${subType}` : ''}`,
      createdBy: producerId,
      createdAt: new Date(),
    }],
  });

  // â”€â”€ Section 2: Send questionnaire email (NOT stored) â”€â”€â”€â”€â”€â”€â”€â”€
  let emailSent = false;
  let emailError = null;
  let emailsSentTo = [];

  if (sendQuestionnaireEmail && questionnaire && Object.keys(questionnaire).length > 0) {
    // Build recipient list:
    // 1. Producer is always included if they have an email
    // 2. Any additional recipients selected by the user
    const toAddresses = new Set();
    if (producer.email) toAddresses.add(producer.email);
    if (Array.isArray(additionalRecipients)) {
      additionalRecipients.forEach((e) => {
        if (e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) toAddresses.add(e);
      });
    }
    const toList = [...toAddresses];

    if (toList.length > 0) {
      try {
        const rows = Object.entries(questionnaire)
          .map(([key, value], idx) => {
            if (!value) return null;
            const label = key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());
            const bg = idx % 2 === 0 ? '#F9FAFB' : '#EEF2FF';
            return `<tr style="background:${bg};">
              <td style="padding:9px 16px;font-weight:600;color:#374151;border-bottom:1px solid #E5E7EB;">${escHtml(label)}</td>
              <td style="padding:9px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(String(value))}</td>
            </tr>`;
          })
          .filter(Boolean)
          .join('');

        const html = `
<div style="font-family:Inter,Arial,sans-serif;background:#F4F5FB;padding:28px;">
  <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);">

    <!-- Header -->
    <div style="background:linear-gradient(135deg,#2E2A7E 0%,#4F46E5 60%,#7C3AED 100%);padding:28px 32px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td>
            <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;">Oracle RMS &middot; London North</p>
            <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;letter-spacing:-.3px;">New Lead Intake</h1>
            <p style="margin:6px 0 0;color:#C7D2FE;font-size:13px;">
              Questionnaire submitted - <strong style="color:#fff;">not stored</strong> in CRM
            </p>
          </td>
          <td style="text-align:right;vertical-align:top;">
            <div style="display:inline-block;background:rgba(255,255,255,.15);border-radius:10px;padding:8px 14px;">
              <p style="margin:0;color:#E0E7FF;font-size:11px;font-weight:600;">Lead ID</p>
              <p style="margin:2px 0 0;color:#fff;font-size:14px;font-weight:800;font-family:monospace;">${lead.leadId}</p>
            </div>
          </td>
        </tr>
      </table>
    </div>

    <!-- Client Summary -->
    <div style="padding:24px 32px 0;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Client Details</p>
      <table style="width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:14px;">
        <tr style="background:#EEF2FF;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;width:38%;border-bottom:1px solid #E5E7EB;">Business / Insured's Name</td>
          <td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(clientName)}</td>
        </tr>
        <tr style="background:#F9FAFB;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Phone</td>
          <td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(phone || '-')}</td>
        </tr>
        <tr style="background:#EEF2FF;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Email</td>
          <td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(email || '-')}</td>
        </tr>
        <tr style="background:#F9FAFB;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Insurance Type</td>
          <td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(insuranceType)}${subType ? `<span style="color:#6366F1;margin-left:6px;font-size:13px;">- ${escHtml(subType)}</span>` : ''}</td>
        </tr>
        <tr style="background:#EEF2FF;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;">Assigned Producer</td>
          <td style="padding:10px 16px;color:#111827;">${escHtml(producer.firstName)} ${escHtml(producer.lastName)}</td>
        </tr>
      </table>
    </div>

    <!-- Questionnaire -->
    <div style="padding:20px 32px 0;">
      <p style="margin:0 0 12px;font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.08em;">Questionnaire Responses</p>
      <table style="width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #E5E7EB;font-size:13px;">
        <thead>
          <tr style="background:#1E1B4B;">
            <th style="padding:9px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;width:38%;">Field</th>
            <th style="padding:9px 16px;text-align:left;color:#A5B4FC;font-weight:600;font-size:11px;text-transform:uppercase;letter-spacing:.08em;">Response</th>
          </tr>
        </thead>
        <tbody>
          ${rows || '<tr><td colspan="2" style="padding:12px 16px;color:#9CA3AF;text-align:center;">No questionnaire data provided.</td></tr>'}
        </tbody>
      </table>
    </div>

    <!-- Footer -->
    <div style="padding:20px 32px;margin-top:20px;border-top:1px solid #E5E7EB;background:#F9FAFB;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="font-size:11px;color:#9CA3AF;">
            <strong style="color:#6B7280;">Submitted:</strong> ${new Date().toLocaleString('en-CA')}
          </td>
          <td style="text-align:right;font-size:11px;color:#9CA3AF;">
            Oracle RMS London North &nbsp;&middot;&nbsp; Authorised use only
          </td>
        </tr>
      </table>
    </div>
  </div>
</div>`;

        // Send to each recipient individually
        for (const recipient of toList) {
          try {
            await sendRawEmail({
              to: recipient,
              subject: `New Lead Questionnaire - ${clientName} (${insuranceType})`,
              html,
            });
            console.log(`[publicLead] Questionnaire sent to ${recipient}`);
          } catch (err) {
            console.error(`[publicLead] Email FAILED for ${recipient}:`, err.message);
            emailError = err.message;
          }
        }

        emailSent = true;
        emailsSentTo = toList;
      } catch (err) {
        emailError = err.message;
        console.error('[publicLead] Email build/send failed:', err.message);
      }
    }
  }

  // â”€â”€ Thank-you email to client (always, if email provided) â”€â”€
  if (email?.trim()) {
    try {
      await sendRawEmail({
        to: email.trim(),
        subject: `Thank You - Your Insurance Application Has Been Received`,
        html: buildThankYouHtml({ clientName, producerName: `${producer.firstName} ${producer.lastName}` }),
      });
    } catch (err) {
      console.warn('[publicLead] Thank-you email failed:', err.message);
    }
  }

  res.status(201).json({
    message: 'Lead submitted successfully.',
    leadId: lead.leadId,
    emailSent,
    emailsSentTo,
    emailError,
  });
});

function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* â”€â”€ Thank-you email HTML â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
function buildThankYouHtml({ clientName, producerName }) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">
    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS &middot; London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Application Received</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Thank you for choosing Oracle RMS</p>
    </td></tr>
    <tr><td style="padding:28px 32px;text-align:center;">
      <div style="width:64px;height:64px;background:#D1FAE5;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 16px;">
        <span style="font-size:28px;">&#10003;</span>
      </div>
      <p style="color:#374151;font-size:15px;margin:0 0 12px;">Hello <strong>${escHtml(clientName)}</strong>,</p>
      <p style="color:#6B7280;font-size:14px;line-height:1.75;margin:0 0 20px;">
        Thank you for your time. We will bind your policy soon.
      </p>
      <p style="color:#6B7280;font-size:13px;line-height:1.6;margin:0 0 20px;">
        Your producer <strong>${escHtml(producerName)}</strong> at Oracle RMS London North
        will review your application and be in touch with you shortly.
      </p>
    </td></tr>
    <tr><td style="padding:14px 32px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North &middot; Private &middot; Authorised use only</p>
    </td></tr>
  </table>
  </td></tr>
</table>
</body></html>`;
}

/* â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |
   POST /api/v1/public/lead/send-intake-link
   Public form "Send to Client" path:
   1. Save lead to DB
   2. Generate intake token
   3. Send intake link email to client
â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â |â | */
export const sendPublicIntakeLink = asyncHandler(async (req, res) => {
  const {
    producerId,
    clientName,
    contactPerson,
    contactPersonLastName,
    email,
    phone,
    street,
    city,
    province,
    postalCode,
    insuranceType,
    subType,
    leadSource,
    notes,
  } = req.body;

  if (!clientName)    throw badRequest('Business / Insured\'s Name is required');
  if (!producerId)    throw badRequest('Please select a producer');
  if (!insuranceType) throw badRequest('Insurance type is required');
  if (!email?.trim()) throw badRequest('Client email is required to send the intake link');

  const producer = await User.findById(producerId).select('firstName lastName email');
  if (!producer) throw badRequest('Selected producer not found');

  // Save lead to DB
  const lead = await Lead.create({
    leadId:           await ids.lead(),
    clientName:       clientName.trim(),
    contactPerson:    contactPerson || '',
    contactPersonLastName: contactPersonLastName || '',
    email:            email.trim(),
    phone:            phone?.trim() || '',
    street:           street || '',
    city:             city || '',
    province:         province || '',
    postalCode:       postalCode || '',
    insuranceType,
    subType:          subType || '',
    leadSource:       leadSource || 'Website',
    expectedPremium:  0,
    currency:         'CAD',
    priority:         'Medium',
    leadStatus:       'New',
    assignedProducer: producerId,
    createdBy:        producerId,
    ownerProducerId:  producerId,
    notes:            notes || '',
    activities: [{
      type:      'created',
      note:      `Public lead - intake link sent to client for ${insuranceType}${subType ? ` / ${subType}` : ''}`,
      createdBy: producerId,
      createdAt: new Date(),
    }],
  });

  // Invalidate any old unused tokens for this lead
  await IntakeToken.updateMany(
    { leadId: lead._id, used: false },
    { used: true, usedAt: new Date() }
  );

  // Generate new token
  const token     = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

  await IntakeToken.create({
    token,
    leadId:     lead._id,
    producerId: producerId,
    expiresAt,
  });

  const baseUrl = config.clientUrl.split(',')[0].trim();
  const intakeUrl = `${baseUrl}/intake/${token}`;

  // Send intake link email to client
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">
    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS &middot; London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Insurance Application Form</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Please complete your insurance questionnaire</p>
    </td></tr>
    <tr><td style="padding:28px 32px;text-align:center;">
      <p style="color:#374151;font-size:15px;margin:0 0 8px;">Hello <strong>${escHtml(clientName)}</strong>,</p>
      <p style="color:#6B7280;font-size:13px;line-height:1.7;margin:0 0 24px;">
        Your producer <strong>${escHtml(producer.firstName)} ${escHtml(producer.lastName)}</strong>
        at Oracle RMS London North has sent you an insurance questionnaire for
        <strong>${escHtml(insuranceType)}${subType ? ` - ${escHtml(subType)}` : ''}</strong>.
        <br>Please fill it out at your earliest convenience.
      </p>
      <a href="${intakeUrl}" style="display:inline-block;background:linear-gradient(135deg,#4F46E5,#7C3AED);color:#fff;text-decoration:none;padding:14px 32px;border-radius:12px;font-size:15px;font-weight:700;letter-spacing:.02em;">
        Start Application &rarr;
      </a>
      <p style="color:#9CA3AF;font-size:12px;margin:20px 0 0;">
        This link expires in <strong>48 hours</strong> and can only be used once.<br>
        If you did not expect this email, please ignore it.
      </p>
    </td></tr>
    <tr><td style="padding:14px 32px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North &middot; Private &middot; Authorised use only</p>
    </td></tr>
  </table>
  </td></tr>
</table>
</body></html>`;

  await sendRawEmail({
    to:      email.trim(),
    subject: `Insurance Application - ${insuranceType} - Action Required`,
    html,
  }).then(() => {
    console.log(`[intake-link] Email sent successfully to ${email.trim()}`);
  }).catch((err) => {
    console.error(`[intake-link] FAILED to send email to ${email.trim()}:`, err.message);
    throw err; // re-throw so frontend gets an error instead of false success
  });

  res.status(201).json({
    message:   `Intake form link sent to ${email.trim()}`,
    leadId:    lead.leadId,
    expiresAt,
  });
});

// POST /api/v1/public/lead/verify-pin
// Verifies a producer's PIN from the public lead form (no auth required).
// Returns { valid: true } or throws 400. Never reveals why it failed beyond "incorrect".
export const verifyProducerPin = asyncHandler(async (req, res) => {
  const { producerId, pin } = req.body;

  if (!producerId) throw badRequest('Producer is required.');
  if (!pin)        throw badRequest('PIN is required.');
  if (!/^\d{4,6}$/.test(String(pin))) throw badRequest('PIN must be 4 to 6 digits.');

  const producer = await User.findOne({ _id: producerId, role: 'producer', isActive: true })
    .select('+pinHash');

  // Generic error — don't reveal whether the producer exists
  if (!producer) throw badRequest('Invalid producer or PIN.');

  if (!producer.pinHash) {
    // Producer has not set a PIN yet — deny with a clear message
    throw badRequest('This producer has not set up a PIN yet. Please contact them.');
  }

  const valid = await producer.comparePin(pin);
  if (!valid) throw badRequest('Incorrect PIN. Please try again.');

  res.json({ valid: true });
});
