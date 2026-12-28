import { createHash } from 'crypto';
import { BillerListing, FetchBillRequest, FetchedBill } from '../interfaces/provider.interface';

const field = (
  label: string,
  pattern: string,
  hint: string,
  maxLength: number,
  keyboard: 'numeric' | 'text' = 'numeric',
  name = 'customerNumber',
) => ({ name, label, pattern, hint, maxLength, keyboard });

const CONSUMER = field('Consumer number', '^\\d{10}$', '10 digits, printed on your bill', 10);
const VEHICLE = field('Vehicle number', '^[A-Z]{2}\\d{2}[A-Z]{0,3}\\d{4}$', 'For example KA01AB1234', 11, 'text');
const DTH_ID = field('Subscriber ID', '^\\d{10,11}$', '10 or 11 digits, shown on your TV or box', 11);
const CARD = field('Last 4 digits of your card', '^\\d{4}$', 'Never enter the full card number', 4);
const MOBILE = field('Registered mobile number', '^[6-9]\\d{9}$', '10 digits', 10, 'numeric', 'mobileNumber');
const POLICY = field('Policy number', '^[A-Z0-9]{8,16}$', '8 to 16 letters and digits', 16, 'text');
const BIRTH_DATE = field('Date of birth', '^\\d{2}/\\d{2}/\\d{4}$', 'DD/MM/YYYY', 10, 'text', 'dateOfBirth');
const STUDENT = field('Student ID', '^[A-Z0-9]{6,12}$', '6 to 12 letters and digits', 12, 'text');

/** Invented names: these companies must not look like real ones that got paid. */
export const DEMO_BILLERS: BillerListing[] = [
  { code: 'DEMO_DTH_SKY', name: 'Demo Sky TV', category: 'dth', region: null, fields: [DTH_ID], amountMode: 'range' },
  {
    code: 'DEMO_DTH_STAR',
    name: 'Demo Star Dish',
    category: 'dth',
    region: null,
    fields: [DTH_ID],
    amountMode: 'range',
  },
  {
    code: 'DEMO_FASTAG_ONE',
    name: 'Demo Bank FASTag',
    category: 'fastag',
    region: null,
    fields: [VEHICLE],
    amountMode: 'range',
  },
  {
    code: 'DEMO_FASTAG_TWO',
    name: 'Demo Highway FASTag',
    category: 'fastag',
    region: null,
    fields: [VEHICLE],
    amountMode: 'range',
  },
  {
    code: 'DEMO_ELEC_NORTH',
    name: 'Demo North Power',
    category: 'electricity',
    region: 'Delhi',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_ELEC_SOUTH',
    name: 'Demo South Electricity',
    category: 'electricity',
    region: 'Karnataka',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_ELEC_WEST',
    name: 'Demo West Energy',
    category: 'electricity',
    region: 'Maharashtra',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_WATER_CITY',
    name: 'Demo City Water Board',
    category: 'water',
    region: 'Karnataka',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_WATER_METRO',
    name: 'Demo Metro Jal',
    category: 'water',
    region: 'Delhi',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_GAS_PIPED',
    name: 'Demo Piped Gas',
    category: 'gas',
    region: 'Gujarat',
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_GAS_LPG',
    name: 'Demo LPG Cylinder',
    category: 'gas',
    region: null,
    fields: [CONSUMER],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_CARD_ONE',
    name: 'Demo Bank Credit Card',
    category: 'credit-card',
    region: null,
    fields: [CARD, MOBILE],
    amountMode: 'range',
  },
  {
    code: 'DEMO_CARD_TWO',
    name: 'Demo Finance Credit Card',
    category: 'credit-card',
    region: null,
    fields: [CARD, MOBILE],
    amountMode: 'range',
  },
  {
    code: 'DEMO_INS_LIFE',
    name: 'Demo Life Insurance',
    category: 'insurance',
    region: null,
    fields: [POLICY, BIRTH_DATE],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_INS_HEALTH',
    name: 'Demo Health Insurance',
    category: 'insurance',
    region: null,
    fields: [POLICY, BIRTH_DATE],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_EDU_SCHOOL',
    name: 'Demo Public School',
    category: 'education',
    region: 'Delhi',
    fields: [STUDENT],
    amountMode: 'exact',
  },
  {
    code: 'DEMO_EDU_COLLEGE',
    name: 'Demo City College',
    category: 'education',
    region: 'Maharashtra',
    fields: [STUDENT],
    amountMode: 'exact',
  },
  { code: 'DEMO_RENT', name: 'Demo Homes', category: 'rent', region: null, fields: [CONSUMER], amountMode: 'range' },
  {
    code: 'DEMO_LOAN',
    name: 'Demo Loans',
    category: 'loan-emi',
    region: null,
    fields: [CONSUMER],
    amountMode: 'exact',
  },
];

const NAMES = ['Asha Demo', 'Ravi Demo', 'Meera Demo', 'Imran Demo'];
const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * The same customer always gets the same bill within a month. Numbers ending in 0 have no bill; what happens to the
 * payment depends on the last digit too (DEMO_SCENARIO_BY_LAST_DIGIT).
 */
export function demoBill({ billerCode, customerNumber }: FetchBillRequest, now = new Date()): FetchedBill {
  const biller = DEMO_BILLERS.find((b) => b.code === billerCode);
  if (!biller || customerNumber.endsWith('0')) return { found: false };

  const month = day(now).slice(0, 7);
  const seed = createHash('sha256').update(`${billerCode}:${customerNumber}:${month}`).digest();
  const customerName = NAMES[seed[0] % NAMES.length];

  if (biller.category === 'credit-card') {
    const total = 1500 + (seed.readUInt16BE(1) % 8000);
    const minimum = Math.max(100, Math.round(total * 0.05));
    return {
      found: true,
      customerName,
      billNumber: null, // may be paid in parts
      dueDate: day(new Date(now.getTime() + 10 * 86_400_000)),
      amount: total,
      minAmount: 1,
      maxAmount: total,
      details: [{ label: 'Minimum due', value: `₹${minimum.toLocaleString('en-IN')}` }],
    };
  }
  if (biller.amountMode === 'range') {
    return {
      found: true,
      customerName,
      billNumber: null,
      dueDate: null,
      amount: null,
      minAmount: 50,
      maxAmount: 10_000,
      details: [{ label: 'Current balance', value: `₹${(seed.readUInt16BE(1) % 400).toLocaleString('en-IN')}` }],
    };
  }
  const amount = 200 + (seed.readUInt16BE(1) % 1800) + (seed[3] % 4) * 0.25;
  return {
    found: true,
    customerName,
    billNumber: `DB${seed.toString('hex').slice(0, 10).toUpperCase()}`,
    dueDate: day(new Date(now.getTime() + 7 * 86_400_000)),
    amount,
    minAmount: amount,
    maxAmount: amount,
    details: [],
  };
}
