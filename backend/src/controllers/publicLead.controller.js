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

/* ─────────────────────────────────────────────────────────────
   POLICY QUESTIONNAIRE DEFINITIONS
   Section 2 questions are NEVER stored in the database.
   They are rendered per insurance type and emailed directly.
───────────────────────────────────────────────────────────── */
export const POLICY_TYPES = {
  'Auto Insurance': {
    subtypes: ['Personal Auto', 'Commercial Auto'],
    questions: [
      // Driver 1
      { section: 'Driver 1', key: 'effectiveDate', label: 'Effective Date', type: 'date' },
      { section: 'Driver 1', key: 'coverageType', label: 'Coverage Type', type: 'select', options: ['Auto Only', 'Auto & Home'] },
      { section: 'Driver 1', key: 'consentMVR', label: 'Consent to pull Auto Plus / MVR', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'dob', label: 'Date of Birth', type: 'date' },
      { section: 'Driver 1', key: 'vin', label: 'VIN Number', type: 'text' },
      { section: 'Driver 1', key: 'registeredOwner', label: 'Registered Owner of the Car', type: 'text' },
      { section: 'Driver 1', key: 'parkingType', label: 'Parking Type', type: 'select', options: ['Garage', 'Driveway', 'Parking Lot', 'Underground'] },
      { section: 'Driver 1', key: 'purchaseDate', label: 'Purchase Date', type: 'date' },
      { section: 'Driver 1', key: 'kmAtPurchase', label: 'KM at Purchase', type: 'number' },
      { section: 'Driver 1', key: 'financed', label: 'Vehicle Financed or Leased?', type: 'select', options: ['Financed', 'Leased', 'Owned'] },
      { section: 'Driver 1', key: 'liability', label: 'Liability', type: 'select', options: ['$1M', '$2M'] },
      { section: 'Driver 1', key: 'deductible', label: 'Deductible', type: 'text' },
      { section: 'Driver 1', key: 'annualKm', label: 'Annual KM', type: 'number' },
      { section: 'Driver 1', key: 'usage', label: 'Usage', type: 'select', options: ['Commute', 'Pleasure'] },
      { section: 'Driver 1', key: 'dailyKm', label: 'Daily KM (if commute)', type: 'number' },
      { section: 'Driver 1', key: 'businessUse', label: 'Business Use / UBER / Delivery?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'winterTire', label: 'Winter Tires?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'licenseNumber', label: 'Driver License Number', type: 'text' },
      { section: 'Driver 1', key: 'g1Date', label: 'G1 Date', type: 'date' },
      { section: 'Driver 1', key: 'g2Date', label: 'G2 Date', type: 'date' },
      { section: 'Driver 1', key: 'gDate', label: 'G Date', type: 'date' },
      { section: 'Driver 1', key: 'outOfProvince', label: 'Out of Province Experience?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'licSuspension', label: 'Suspension of License?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'firstInsuranceDate', label: 'First Insurance Date', type: 'date' },
      { section: 'Driver 1', key: 'currentInsuranceDate', label: 'Current Insurance Date', type: 'date' },
      { section: 'Driver 1', key: 'claims', label: 'Any Claims?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'claimDate', label: 'Date of Claim', type: 'date' },
      { section: 'Driver 1', key: 'atFault', label: 'At Fault?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'tickets', label: 'Tickets / Convictions', type: 'text' },
      { section: 'Driver 1', key: 'maritalStatus', label: 'Marital Status', type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'] },
      { section: 'Driver 1', key: 'nonPaymentCancel', label: 'Any cancellations for non-payment?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 1', key: 'insuranceGap', label: 'Any gap in insurance?', type: 'select', options: ['Yes', 'No'] },
      // Driver 2
      { section: 'Driver 2', key: 'd2Name', label: 'Driver 2 Name', type: 'text' },
      { section: 'Driver 2', key: 'd2Dob', label: 'Date of Birth', type: 'date' },
      { section: 'Driver 2', key: 'd2ConsentMVR', label: 'Consent to pull Auto Plus / MVR', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 2', key: 'd2Vin', label: 'VIN Number (if 2nd car)', type: 'text' },
      { section: 'Driver 2', key: 'd2LicenseNumber', label: 'Driver License Number', type: 'text' },
      { section: 'Driver 2', key: 'd2LicClass', label: 'G1 / G2 / G Date', type: 'text' },
      { section: 'Driver 2', key: 'd2Claims', label: 'Any Claims?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Driver 2', key: 'd2MaritalStatus', label: 'Marital Status', type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'] },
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
      { section: 'Building', key: 'constructionWalls', label: 'Construction — Walls', type: 'text' },
      { section: 'Building', key: 'constructionRoof', label: 'Construction — Roof', type: 'text' },
      { section: 'Building', key: 'electricalSystem', label: 'Electrical System', type: 'text' },
      { section: 'Building', key: 'heating', label: 'Heating', type: 'text' },
      { section: 'Building', key: 'sprinkler', label: 'Sprinkler System?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Building', key: 'burglarAlarm', label: 'Burglar Alarm', type: 'select', options: ['Monitored', 'Local', 'None'] },
      { section: 'Coverage', key: 'liability', label: 'Commercial General Liability Limit', type: 'select', options: ['$1,000,000', '$2,000,000', '$3,000,000', '$5,000,000'] },
      { section: 'Coverage', key: 'propertyBuilding', label: 'Property — Building ($)', type: 'number' },
      { section: 'Coverage', key: 'propertyEquipment', label: 'Property — Equipment ($)', type: 'number' },
      { section: 'Coverage', key: 'propertyStock', label: 'Property — Stock ($)', type: 'number' },
    ],
  },

  'Vacant Land': {
    subtypes: ['Quote Only', 'Please Bind'],
    questions: [
      // Applicant
      { section: 'Applicant Information', key: 'mailingAddress',   label: 'Mailing Address',                       type: 'text' },
      { section: 'Applicant Information', key: 'city',             label: 'City',                                  type: 'text' },
      { section: 'Applicant Information', key: 'province',         label: 'Province',                              type: 'text' },
      { section: 'Applicant Information', key: 'postalCode',       label: 'Postal Code',                           type: 'text' },
      { section: 'Applicant Information', key: 'principals',       label: 'Principals (if in a company name)',     type: 'text' },

      // Land Details
      { section: 'Land Details', key: 'legalDescription',    label: 'Legal Description of Land / Location (including postal code)', type: 'textarea' },
      { section: 'Land Details', key: 'sizeOfLand',          label: 'Size of Land',                                                  type: 'text' },
      { section: 'Land Details', key: 'fullyFenced',         label: 'Is the property fully fenced?',                                 type: 'select', options: ['Yes', 'No'] },
      { section: 'Land Details', key: 'signsPosted',         label: 'Are there any signs posted (e.g. private property)?',           type: 'select', options: ['Yes', 'No'] },
      { section: 'Land Details', key: 'hazards',             label: 'Are there any hazards or attractive nuisances? (ponds, pits, machinery, debris, etc.)', type: 'select', options: ['Yes', 'No'] },
      { section: 'Land Details', key: 'hazardsExplain',      label: 'If yes, explain hazards',                                       type: 'textarea' },

      // Vacancy
      { section: 'Vacancy', key: 'vacantHowLong',       label: 'How long has the property been vacant?',                              type: 'text' },
      { section: 'Vacancy', key: 'vacantWhy',           label: 'Why is it vacant?',                                                   type: 'text' },
      { section: 'Vacancy', key: 'anticipatedFuture',   label: 'What is the anticipated future of this land?',                        type: 'textarea' },
      { section: 'Vacancy', key: 'vacancyDuration',     label: 'What will be the approximate duration of vacancy?',                   type: 'text' },
      { section: 'Vacancy', key: 'checkedHowOften',     label: 'How often is the property being checked?',                            type: 'text' },
      { section: 'Vacancy', key: 'maintainedCondition', label: 'Is property maintained in usable and salable condition at all times?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Vacancy', key: 'publicUse',           label: 'Is there any public use of the land permitted? (skiing, hunting, snowmobile, horseback, swimming, etc.)', type: 'textarea' },

      // Building Details
      { section: 'Building Details', key: 'buildingsOnProperty',  label: 'Are there any buildings on the property?',         type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'buildingAge',           label: 'Age of Building (if applicable)',                   type: 'text' },
      { section: 'Building Details', key: 'openingsCovered',       label: 'Openings covered / boarded?',                      type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'fireExtinguishers',     label: 'Does property have fire extinguishers?',            type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'smokeDetectors',        label: 'Operable smoke detectors?',                        type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'alarmSystem',           label: 'Alarm system?',                                    type: 'select', options: ['Yes', 'No'] },
      { section: 'Building Details', key: 'preventUnoccupied',     label: 'What means have been taken to prevent building from looking unoccupied?', type: 'textarea' },

      // Pollution
      { section: 'Pollution Exposures', key: 'undergroundTank',   label: 'Does the land contain (or has it ever contained) an above or underground tank?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Pollution Exposures', key: 'contaminated',       label: 'Is the land deemed to be contaminated?',                                         type: 'select', options: ['Yes', 'No'] },

      // Schedule
      { section: 'Properties Schedule', key: 'property1Address',   label: 'Property 1 — Address',      type: 'text' },
      { section: 'Properties Schedule', key: 'property1Desc',      label: 'Property 1 — Description',  type: 'text' },
      { section: 'Properties Schedule', key: 'property2Address',   label: 'Property 2 — Address',      type: 'text' },
      { section: 'Properties Schedule', key: 'property2Desc',      label: 'Property 2 — Description',  type: 'text' },
      { section: 'Properties Schedule', key: 'property3Address',   label: 'Property 3 — Address',      type: 'text' },
      { section: 'Properties Schedule', key: 'property3Desc',      label: 'Property 3 — Description',  type: 'text' },

      // Previous Insurance
      { section: 'Previous Insurance', key: 'prevInsuranceType',   label: 'Type of previous insurance',                               type: 'text' },
      { section: 'Previous Insurance', key: 'prevInsurer',         label: 'Previous insurance company and Policy #',                  type: 'text' },
      { section: 'Previous Insurance', key: 'renewalOffered',      label: 'Is renewal being offered?',                                type: 'select', options: ['Yes', 'No'] },
      { section: 'Previous Insurance', key: 'renewalDeclineReason',label: 'If renewal not offered, explain',                          type: 'textarea' },
      { section: 'Previous Insurance', key: 'lossHistory',         label: 'Loss history (date; paid/estimated amount; cause; open/closed)', type: 'textarea' },

      // Limits
      { section: 'Limits Required', key: 'targetPremium',        label: 'Target Premium ($)',              type: 'number' },
      { section: 'Limits Required', key: 'generalLiability',     label: 'General Liability Limit Required', type: 'select', options: ['$1,000,000', '$2,000,000', '$3,000,000', '$5,000,000'] },
      { section: 'Limits Required', key: 'deductibleRequested',  label: 'Deductible Requested',            type: 'select', options: ['$1,000', '$2,500', '$5,000'] },
    ],
  },

  'Snow Removal': {
    subtypes: ['Residential', 'Commercial', 'Industrial', 'Mixed'],
    questions: [
      // Business Info
      { section: 'Business Information', key: 'mailingAddress',        label: 'Mailing Address',                                                type: 'text' },
      { section: 'Business Information', key: 'locationAddress',       label: 'Location Address',                                               type: 'text' },
      { section: 'Business Information', key: 'smartAboutSalt',        label: 'Have you or employees taken specific training (e.g. Smart about Salt)?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Business Information', key: 'priorInsurer',          label: 'Prior Insurer',                                                  type: 'text' },
      { section: 'Business Information', key: 'targetPremium',         label: 'Target Premium ($)',                                             type: 'number' },
      { section: 'Business Information', key: 'claimsExperience',      label: 'Claims Experience for past 6 years',                             type: 'textarea' },
      { section: 'Business Information', key: 'yearsInBusiness',       label: 'Years in Business',                                              type: 'number' },
      { section: 'Business Information', key: 'yearsExperience',       label: 'Years of Snow Removal Experience',                               type: 'number' },
      { section: 'Business Information', key: 'annualRevenue',         label: 'Annual Revenues from ALL operations ($)',                        type: 'number' },
      { section: 'Business Information', key: 'snowRemovalRevenue',    label: 'Revenues from snow removal operations ($)',                      type: 'number' },
      { section: 'Business Information', key: 'snowRevenueYear1',      label: 'Snow Removal Revenue — Year 1 ($)',                              type: 'number' },
      { section: 'Business Information', key: 'snowRevenueYear2',      label: 'Snow Removal Revenue — Year 2 ($)',                              type: 'number' },
      { section: 'Business Information', key: 'numVehicles',           label: 'Number of vehicles used for snow removal',                       type: 'number' },
      { section: 'Business Information', key: 'vehiclesLicensed',      label: 'Are vehicles licensed for the road?',                            type: 'select', options: ['Yes', 'No'] },
      { section: 'Business Information', key: 'numEmployees',          label: 'Number of Employees (total)',                                    type: 'number' },
      { section: 'Business Information', key: 'numSnowEmployees',      label: 'Number of Employees doing Snow Removal',                         type: 'number' },

      // Breakdown of Areas Cleared
      { section: 'Breakdown of Areas Cleared', key: 'revenueResidentialDriveways',  label: 'Residential Driveways ($)',              type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueCommercialDriveways',   label: 'Commercial Driveways ($)',               type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueIndustrialDriveways',   label: 'Industrial Driveways ($)',               type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueParkingLotsSmall',      label: 'Parking Lots — less than 50 spaces ($)', type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueParkingLotsLarge',      label: 'Parking Lots — over 50 spaces ($)',      type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueRoads',                 label: 'Roads ($)',                              type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueHighways',              label: 'Highways ($)',                           type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueWalkways',              label: 'Walkways ($)',                           type: 'number' },
      { section: 'Breakdown of Areas Cleared', key: 'revenueOther',                 label: 'Other areas — describe and amount ($)',  type: 'text' },

      // Operations
      { section: 'Operations', key: 'ploughSchedule',       label: 'Do you plough / clear snow on:',                                     type: 'select', options: ['Own timetable', 'Only upon customer calls', 'Written contract'] },
      { section: 'Operations', key: 'timetableCriteria',    label: 'If own timetable — what criteria is set in place?',                  type: 'textarea' },
      { section: 'Operations', key: 'equipmentUsed',        label: 'How is work completed (describe equipment / vehicles used)?',        type: 'textarea' },
      { section: 'Operations', key: 'sandAndSalt',          label: 'Do you apply sand and salt to cleared areas?',                       type: 'select', options: ['Yes', 'No'] },
      { section: 'Operations', key: 'snowPilesRemoved',     label: 'Are snow piles removed?',                                            type: 'select', options: ['Yes', 'No'] },
      { section: 'Operations', key: 'snowPilesDetails',     label: 'If responsible for snow pile removal, provide details',              type: 'textarea' },

      // Logs & Contracts
      { section: 'Logs & Contracts', key: 'keepLog',               label: 'Do you keep a log of job details? (why, when arrived, tasks)',    type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'logRetentionPeriod',    label: 'How long are logbook records retained?',                          type: 'text' },
      { section: 'Logs & Contracts', key: 'writtenContracts',      label: 'Do you have written contracts with customers?',                   type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'holdHarmless',          label: 'Are there Hold Harmless Agreements in place?',                    type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'holdHarmlessInFavour',  label: 'If yes, are they in your favour?',                               type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'holdHarmlessExplain',   label: 'If not in your favour, explain why',                             type: 'textarea' },
      { section: 'Logs & Contracts', key: 'verbalContracts',       label: 'Are there verbal contracts with customers?',                     type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'verbalContractDetails', label: 'If yes, provide full details of work under verbal contracts',    type: 'textarea' },
      { section: 'Logs & Contracts', key: 'municipalContracts',    label: 'Do you enter into Municipal or Provincial contracts?',           type: 'select', options: ['Yes', 'No'] },
      { section: 'Logs & Contracts', key: 'municipalContractDesc', label: 'If yes, describe municipal/provincial contracts',               type: 'textarea' },

      // Subcontractors
      { section: 'Subcontracting', key: 'subcontracts',            label: 'Do you subcontract work to others?',                                              type: 'select', options: ['Yes', 'No'] },
      { section: 'Subcontracting', key: 'subCertificates',         label: 'Do you obtain certificates of insurance from subcontractors?',                    type: 'select', options: ['Yes', 'No'] },
      { section: 'Subcontracting', key: 'subLiabilityLimit',       label: 'Liability limit required for subcontractors to hold',                             type: 'select', options: ['$1 MM', '$2 MM', '$3 MM', '$5 MM', 'N/A — subs not used'] },
      { section: 'Subcontracting', key: 'subPct',                  label: 'What percentage of work is subcontracted? (%)',                                   type: 'number' },
      { section: 'Subcontracting', key: 'subAdditionalInsured',    label: 'Is insured added as Additional Insured to subcontractor\'s insurance?',           type: 'select', options: ['Yes', 'No'] },
      { section: 'Subcontracting', key: 'airportWork',             label: 'Do you plough / clear any areas used by aircraft or on airport property?',        type: 'select', options: ['Yes', 'No'] },
    ],
  },

  'Trades & Contractors': {
    subtypes: ['Residential', 'Commercial', 'Industrial', 'Mixed Residential & Commercial'],
    questions: [
      // General Information
      { section: 'General Information', key: 'mailingAddress',          label: 'Mailing Address',                                                        type: 'text' },
      { section: 'General Information', key: 'city',                    label: 'City',                                                                   type: 'text' },
      { section: 'General Information', key: 'province',                label: 'Province',                                                               type: 'text' },
      { section: 'General Information', key: 'postalCode',              label: 'Postal Code',                                                            type: 'text' },
      { section: 'General Information', key: 'yearEstablished',         label: 'Year Company Established',                                               type: 'number' },
      { section: 'General Information', key: 'yearsExperience',         label: 'Years of Experience',                                                    type: 'number' },
      { section: 'General Information', key: 'keyPersonnel15yrs',       label: 'Do any key personnel have over 15 years of experience?',                  type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'lossesLast5yrs',          label: 'Has applicant had any losses in last 5 years?',                           type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'lossDetails',             label: 'If yes, provide loss details',                                           type: 'textarea' },
      { section: 'General Information', key: 'currentInsuranceInForce', label: 'Is there a current insurance policy in force?',                           type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'currentInsurer',          label: 'Current Insurer and Policy #',                                           type: 'text' },
      { section: 'General Information', key: 'insurerCancelledBefore',  label: 'Has any insurer ever cancelled, declined or refused to renew?',           type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'cancelDetails',           label: 'If yes, provide details',                                               type: 'textarea' },
      { section: 'General Information', key: 'differentNameBefore',     label: 'Has the applicant ever operated under a different name?',                 type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'differentNameDetails',    label: 'If yes, provide details',                                               type: 'text' },
      { section: 'General Information', key: 'claimsPriorEntities',     label: 'Have there been any claims against prior entities?',                     type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'claimsPriorDetails',      label: 'If yes, provide details',                                               type: 'textarea' },
      { section: 'General Information', key: 'operationsInCanada',      label: 'Do all operations and sales take place strictly in Canada?',              type: 'select', options: ['Yes', 'No'] },
      { section: 'General Information', key: 'operationsDetails',       label: 'If no, provide details',                                                type: 'text' },

      // Liability Coverage
      { section: 'Liability Coverage', key: 'holdHarmless',             label: 'Do you assume liability under any hold harmless agreements or contracts?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Liability Coverage', key: 'holdHarmlessDetails',      label: 'If yes, provide details',                                                 type: 'textarea' },

      // Operations
      { section: 'Operations', key: 'operationsDescription',       label: 'Description of operations performed (from operations class list)',    type: 'textarea' },
      { section: 'Operations', key: 'actualGrossRevenue',          label: 'Actual Gross Revenue — past 12 months ($)',                           type: 'number' },
      { section: 'Operations', key: 'estimatedGrossRevenue',       label: 'Estimated Gross Revenue — next 12 months ($)',                        type: 'number' },
      { section: 'Operations', key: 'subcontractedPct',            label: 'Projected % to be sub-contracted',                                   type: 'number' },
      { section: 'Operations', key: 'commercialPct',               label: 'Percentage of operations that are Commercial (%)',                   type: 'number' },
      { section: 'Operations', key: 'residentialPct',              label: 'Percentage of operations that are Residential (%)',                  type: 'number' },
      { section: 'Operations', key: 'scopeOfServices',             label: 'Please describe scope of services',                                  type: 'textarea' },
      { section: 'Operations', key: 'largestProject',              label: 'Details of most recent / largest project',                          type: 'textarea' },

      // Subcontracting
      { section: 'Subcontracting', key: 'subcontractsWork',         label: 'Do you subcontract any work to others?',                                              type: 'select', options: ['Yes', 'No'] },
      { section: 'Subcontracting', key: 'subPct',                   label: 'If yes, what percentage is subcontracted? (%)',                                       type: 'number' },
      { section: 'Subcontracting', key: 'subCGL2M',                 label: 'Do subcontractors always have CGL coverage with min. $2M limit? (Certificates collected)', type: 'select', options: ['Yes', 'No'] },

      // Products & Rentals
      { section: 'Products & Rentals', key: 'retailSalesOver30pct',   label: 'Do retail product sales make up more than 30% of total annual receipts?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Products & Rentals', key: 'retailSalesDetails',     label: 'If yes, describe',                                                        type: 'textarea' },
      { section: 'Products & Rentals', key: 'rentalRevenueOver30pct', label: 'Do revenues from renting/leasing equipment make up more than 30%?',       type: 'select', options: ['Yes', 'No'] },
      { section: 'Products & Rentals', key: 'rentalDetails',          label: 'If yes, describe',                                                        type: 'textarea' },
      { section: 'Products & Rentals', key: 'designConsulting',       label: 'Do you or your staff perform original design, inspection for fee, or consulting?', type: 'select', options: ['Yes', 'No'] },
      { section: 'Products & Rentals', key: 'designDetails',          label: 'If yes, describe',                                                        type: 'textarea' },

      // Special Operations
      { section: 'Special Operations', key: 'airportWork',            label: 'Airport Work',                                     type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'blasting',               label: 'Blasting / Use of Explosives',                     type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'buildingEnvelope',       label: 'Building Envelope Repair / Restoration',           type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'caissons',               label: 'Caissons',                                         type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'contaminatedSites',      label: 'Contaminated Sites',                               type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'dams',                   label: 'Dams',                                             type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'excavating',             label: 'Excavating',                                       type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'fireExtinguishing',      label: 'Fire Extinguishing Services',                      type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'gasMainWork',            label: 'Gas Main Work',                                    type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'loggingMining',          label: 'Logging / Mining',                                 type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'oilGasProduction',       label: 'Oil & Gas Field Production',                       type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'openFireWork',           label: 'Open Fire Work',                                   type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'poolHotTub',             label: 'Pool & Hot Tub Installation',                      type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'radioactiveMaterials',   label: 'Radioactive Materials',                            type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'railwayWork',            label: 'Railway Work',                                     type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'raisingMovingBuildings', label: 'Raising or Moving Buildings',                      type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'reservoirConstruction',  label: 'Reservoir Construction',                           type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'scaffolding',            label: 'Scaffolding / Temporary Stands',                   type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'shoringUnderpinning',    label: 'Shoring / Underpinning',                           type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'snowRemoval',            label: 'Snow Removal',                                     type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'tunnelingBridging',      label: 'Tunneling / Bridging',                             type: 'select', options: ['Yes', 'No'] },
      { section: 'Special Operations', key: 'specialOpsDetails',      label: 'If yes to any above, provide full details',        type: 'textarea' },

      // Limits
      { section: 'Limits', key: 'cglLimit',          label: 'CGL Limit of Liability',           type: 'select', options: ['$1 Million', '$2 Million', '$5 Million'] },
      { section: 'Limits', key: 'eoLimit',           label: 'Optional E&O Coverage Limit',      type: 'select', options: ['None — N/A', '$100,000', '$250,000', '$500,000'] },
      { section: 'Limits', key: 'deductible',        label: 'Deductible',                       type: 'select', options: ['$1,000', '$2,500', '$5,000'] },
      { section: 'Limits', key: 'noaSPF',            label: 'NOA SPF No. 6 Limit',              type: 'select', options: ['$1 Million', '$2 Million', '$5 Million'] },
      { section: 'Limits', key: 'tenantsLiability',  label: 'Tenants Legal Liability',          type: 'select', options: ['$500,000', '$1 Million', '$2 Million'] },

      // Contractor Equipment
      { section: "Contractor's Equipment & Tools", key: 'equipmentCoverage',         label: 'Do you require coverage for equipment and/or tools?',              type: 'select', options: ['Yes', 'No'] },
      { section: "Contractor's Equipment & Tools", key: 'toolsLimit',               label: 'Tools Limit (ACV) — items under $2,500 each ($)',                  type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'installationFloater',      label: 'Installation Floater ($)',                                        type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'equipNewLimit',            label: 'Contractors Equipment — less than 3 years old, RC ($)',            type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'equipOldLimit',            label: 'Contractors Equipment — over 3 years old, ACV ($)',               type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'rentedEquipment',          label: 'Rented / Leased / Borrowed Equipment ($)',                        type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'annualRentedRevenue',      label: 'Annual revenue spent on rented equipment ($)',                    type: 'number' },
      { section: "Contractor's Equipment & Tools", key: 'equipmentSchedule',        label: 'Equipment Schedule (Item description, Year, Make, Model, Serial #, Limit — list each)', type: 'textarea' },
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

// GET /api/v1/public/lead/producers — list active producers for dropdown
export const getProducers = asyncHandler(async (req, res) => {
  const producers = await User.find({ role: 'producer', isActive: true })
    .select('firstName lastName email')
    .lean();
  res.json({ producers });
});

// POST /api/v1/public/lead/submit
// Section 1: saved to DB as a new Lead
// Section 2: emailed directly to selected recipients — NEVER stored
export const submitPublicLead = asyncHandler(async (req, res) => {
  const {
    // Section 1 — DB fields
    producerId,
    clientName,
    email,
    phone,
    address,
    insuranceType,
    subType,
    leadSource,
    notes,
    // Section 2 — email-only questionnaire
    questionnaire,            // object { key: value }
    sendQuestionnaireEmail,   // boolean
    additionalRecipients,     // array of email strings chosen by user
  } = req.body;

  if (!clientName) throw badRequest('Client name is required');
  if (!producerId) throw badRequest('Please select a producer');
  if (!insuranceType) throw badRequest('Insurance type is required');

  // Verify producer exists
  const producer = await User.findById(producerId).select('firstName lastName email');
  if (!producer) throw badRequest('Selected producer not found');

  // ── Section 1: Save lead to DB ──────────────────────────────
  const lead = await Lead.create({
    leadId: await ids.lead(),
    clientName: clientName.trim(),
    email: email?.trim() || '',
    phone: phone?.trim() || '',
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
      note: `Public lead submitted — ${insuranceType}${subType ? ` / ${subType}` : ''}`,
      createdBy: producerId,
      createdAt: new Date(),
    }],
  });

  // ── Section 2: Send questionnaire email (NOT stored) ────────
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
            <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;">Oracle RMS · London North</p>
            <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;letter-spacing:-.3px;">New Lead Intake</h1>
            <p style="margin:6px 0 0;color:#C7D2FE;font-size:13px;">
              Questionnaire submitted — <strong style="color:#fff;">not stored</strong> in CRM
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
          <td style="padding:10px 16px;font-weight:700;color:#374151;width:38%;border-bottom:1px solid #E5E7EB;">Client Name</td>
          <td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(clientName)}</td>
        </tr>
        <tr style="background:#F9FAFB;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Phone</td>
          <td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(phone || '—')}</td>
        </tr>
        <tr style="background:#EEF2FF;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Email</td>
          <td style="padding:10px 16px;color:#111827;border-bottom:1px solid #E5E7EB;">${escHtml(email || '—')}</td>
        </tr>
        <tr style="background:#F9FAFB;">
          <td style="padding:10px 16px;font-weight:700;color:#374151;border-bottom:1px solid #E5E7EB;">Insurance Type</td>
          <td style="padding:10px 16px;color:#111827;font-weight:600;border-bottom:1px solid #E5E7EB;">${escHtml(insuranceType)}${subType ? `<span style="color:#6366F1;margin-left:6px;font-size:13px;">— ${escHtml(subType)}</span>` : ''}</td>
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
            Oracle RMS London North &nbsp;·&nbsp; Authorised use only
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
              subject: `New Lead Questionnaire — ${clientName} (${insuranceType})`,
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

  // ── Thank-you email to client (always, if email provided) ──
  if (email?.trim()) {
    try {
      await sendRawEmail({
        to: email.trim(),
        subject: `Thank You — Your Insurance Application Has Been Received`,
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

/* ── Thank-you email HTML ──────────────────────────────────── */
function buildThankYouHtml({ clientName, producerName }) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">
    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS · London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Application Received</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Thank you for choosing Oracle RMS</p>
    </td></tr>
    <tr><td style="padding:28px 32px;text-align:center;">
      <div style="width:64px;height:64px;background:#D1FAE5;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 16px;">
        <span style="font-size:28px;">✓</span>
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
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North · Private · Authorised use only</p>
    </td></tr>
  </table>
  </td></tr>
</table>
</body></html>`;
}

/* ══════════════════════════════════════════════════════════════
   POST /api/v1/public/lead/send-intake-link
   Public form "Send to Client" path:
   1. Save lead to DB
   2. Generate intake token
   3. Send intake link email to client
══════════════════════════════════════════════════════════════ */
export const sendPublicIntakeLink = asyncHandler(async (req, res) => {
  const {
    producerId,
    clientName,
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

  if (!clientName)    throw badRequest('Client name is required');
  if (!producerId)    throw badRequest('Please select a producer');
  if (!insuranceType) throw badRequest('Insurance type is required');
  if (!email?.trim()) throw badRequest('Client email is required to send the intake link');

  const producer = await User.findById(producerId).select('firstName lastName email');
  if (!producer) throw badRequest('Selected producer not found');

  // Save lead to DB
  const lead = await Lead.create({
    leadId:           await ids.lead(),
    clientName:       clientName.trim(),
    email:            email.trim(),
    phone:            phone?.trim() || '',
    street:           street || '',
    city:             city || '',
    province:         province || '',
    postalCode:       postalCode || '',
    insuranceType,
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
      note:      `Public lead — intake link sent to client for ${insuranceType}${subType ? ` / ${subType}` : ''}`,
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

  const intakeUrl = `${config.clientUrl}/intake/${token}`;

  // Send intake link email to client
  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background:#F4F5FB;font-family:Inter,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F5FB;padding:32px 16px;">
  <tr><td align="center">
  <table width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #E5E7EB;box-shadow:0 4px 24px rgba(30,27,75,.10);" cellpadding="0" cellspacing="0">
    <tr><td style="background:linear-gradient(135deg,#1E1B4B,#4F46E5);padding:28px 32px;text-align:center;">
      <p style="margin:0 0 4px;color:#A5B4FC;font-size:11px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">Oracle RMS · London North</p>
      <h1 style="margin:0;color:#fff;font-size:22px;font-weight:800;">Insurance Application Form</h1>
      <p style="margin:8px 0 0;color:#C7D2FE;font-size:13px;">Please complete your insurance questionnaire</p>
    </td></tr>
    <tr><td style="padding:28px 32px;text-align:center;">
      <p style="color:#374151;font-size:15px;margin:0 0 8px;">Hello <strong>${escHtml(clientName)}</strong>,</p>
      <p style="color:#6B7280;font-size:13px;line-height:1.7;margin:0 0 24px;">
        Your producer <strong>${escHtml(producer.firstName)} ${escHtml(producer.lastName)}</strong>
        at Oracle RMS London North has sent you an insurance questionnaire for
        <strong>${escHtml(insuranceType)}${subType ? ` — ${escHtml(subType)}` : ''}</strong>.
        <br>Please fill it out at your earliest convenience.
      </p>
      <a href="${intakeUrl}" style="display:inline-block;background:linear-gradient(135deg,#4F46E5,#7C3AED);color:#fff;text-decoration:none;padding:14px 32px;border-radius:12px;font-size:15px;font-weight:700;letter-spacing:.02em;">
        Start Application →
      </a>
      <p style="color:#9CA3AF;font-size:12px;margin:20px 0 0;">
        This link expires in <strong>48 hours</strong> and can only be used once.<br>
        If you did not expect this email, please ignore it.
      </p>
    </td></tr>
    <tr><td style="padding:14px 32px;background:#F9FAFB;border-top:1px solid #E5E7EB;text-align:center;">
      <p style="margin:0;font-size:11px;color:#9CA3AF;">Oracle RMS London North · Private · Authorised use only</p>
    </td></tr>
  </table>
  </td></tr>
</table>
</body></html>`;

  await sendRawEmail({
    to:      email.trim(),
    subject: `Insurance Application — ${insuranceType} · Action Required`,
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
