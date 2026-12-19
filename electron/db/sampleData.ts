import { addDaysIso, todayIso } from '../../src/shared/format';
import type { CreateDebtInput, CreateHoldingInput, CreateRecurringInput, CreateTransactionInput } from '../../src/shared/types';

export interface SampleDataset {
  upiOpeningBalancePaise: number;
  cashOpeningBalancePaise: number;
  savingsAccount: {
    id: string;
    name: string;
    openingBalancePaise: number;
  };
  transactions: CreateTransactionInput[];
  recurringBills: CreateRecurringInput[];
  holdings: CreateHoldingInput[];
  debts: CreateDebtInput[];
}

export function buildSampleDataset(referenceDate: string = todayIso()): SampleDataset {
  const d = (offsetDays: number) => addDaysIso(referenceDate, offsetDays);

  const transactions: CreateTransactionInput[] = [
    // Income & allowance
    {
      type: 'income',
      amountPaise: 800000, // ₹8,000
      date: d(-28),
      description: 'Monthly family allowance',
      merchant: 'Family Transfer',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_allowance',
      notes: 'Monthly hostel & living allowance',
    },
    {
      type: 'income',
      amountPaise: 1200000, // ₹12,000
      date: d(-16),
      description: 'Part-time dev stipend',
      merchant: 'TechLabs',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_salary',
      notes: 'Remote internship payout',
    },
    {
      type: 'income',
      amountPaise: 14900, // ₹149
      date: d(-9),
      description: 'GPay cashback & order refund',
      merchant: 'Swiggy',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_refund',
    },

    // Transfers
    {
      type: 'transfer',
      amountPaise: 150000, // ₹1,500
      date: d(-25),
      description: 'ATM cash withdrawal',
      merchant: 'HDFC ATM',
      accountId: 'acc_upi_bank',
      toAccountId: 'acc_cash',
      notes: 'Pocket cash for chai and autos',
    },
    {
      type: 'transfer',
      amountPaise: 300000, // ₹3,000
      date: d(-14),
      description: 'Moved to savings reserve',
      accountId: 'acc_upi_bank',
      toAccountId: 'acc_savings',
      notes: 'Monthly savings goal',
    },
    {
      type: 'transfer',
      amountPaise: 50000, // ₹500
      date: d(-5),
      description: 'ATM cash withdrawal',
      merchant: 'SBI ATM',
      accountId: 'acc_upi_bank',
      toAccountId: 'acc_cash',
    },

    // Expenses across the last 30 days
    {
      type: 'expense',
      amountPaise: 4500, // ₹45
      date: d(0),
      description: 'Masala chai & samosa',
      merchant: 'Tapri',
      accountId: 'acc_cash',
      categoryId: 'cat_food',
    },
    {
      type: 'expense',
      amountPaise: 28000, // ₹280
      date: d(0),
      description: 'Swiggy dinner bowl',
      merchant: 'Swiggy',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_food',
    },
    {
      type: 'expense',
      amountPaise: 9000, // ₹90
      date: d(-1),
      description: 'Auto rickshaw to metro',
      merchant: 'Namma Yatri',
      accountId: 'acc_cash',
      categoryId: 'cat_transport',
    },
    {
      type: 'expense',
      amountPaise: 35000, // ₹350
      date: d(-1),
      description: 'Movie ticket & popcorn',
      merchant: 'BookMyShow',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_entertainment',
    },
    {
      type: 'expense',
      amountPaise: 42000, // ₹420
      date: d(-2),
      description: 'Blinkit fruits, milk & bread',
      merchant: 'Blinkit',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_groceries',
    },
    {
      type: 'expense',
      amountPaise: 14500, // ₹145
      date: d(-3),
      description: 'Rapido bike ride',
      merchant: 'Rapido',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_transport',
    },
    {
      type: 'expense',
      amountPaise: 6000, // ₹60
      date: d(-4),
      description: 'Filter coffee & bun',
      merchant: 'Campus Canteen',
      accountId: 'acc_cash',
      categoryId: 'cat_food',
    },
    {
      type: 'expense',
      amountPaise: 24000, // ₹240
      date: d(-6),
      description: 'Vitamin D & paracetamol',
      merchant: 'Apollo Pharmacy',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_health',
    },
    {
      type: 'expense',
      amountPaise: 49900, // ₹499
      date: d(-8),
      description: 'USB-C cable & notebook',
      merchant: 'Amazon',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_shopping',
    },
    {
      type: 'expense',
      amountPaise: 20000, // ₹200
      date: d(-10),
      description: 'Metro smart card recharge',
      merchant: 'Metro Rail',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_transport',
    },
    {
      type: 'expense',
      amountPaise: 19500, // ₹195
      date: d(-11),
      description: 'Zomato biryani lunch',
      merchant: 'Zomato',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_food',
    },
    {
      type: 'expense',
      amountPaise: 12000, // ₹120
      date: d(-13),
      description: 'Laundry & ironing',
      merchant: 'Campus Dhobi',
      accountId: 'acc_cash',
      categoryId: 'cat_personal_misc',
    },
    {
      type: 'expense',
      amountPaise: 64000, // ₹640
      date: d(-15),
      description: 'Weekly groceries & snacks',
      merchant: 'DMart',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_groceries',
    },
    {
      type: 'expense',
      amountPaise: 11900, // ₹119
      date: d(-18),
      description: 'Spotify Premium renewal',
      merchant: 'Spotify',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    },
    {
      type: 'expense',
      amountPaise: 29900, // ₹299
      date: d(-20),
      description: 'Jio 28-day recharge',
      merchant: 'Jio',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    },
    {
      type: 'expense',
      amountPaise: 32000, // ₹320
      date: d(-22),
      description: 'Masala dosa & filter coffee',
      merchant: 'Udupi Darshini',
      accountId: 'acc_cash',
      categoryId: 'cat_food',
    },
    {
      type: 'expense',
      amountPaise: 79900, // ₹799
      date: d(-24),
      description: 'Hostel Wi-Fi fiber plan',
      merchant: 'ACT Fibernet',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    },
    {
      type: 'expense',
      amountPaise: 18000, // ₹180
      date: d(-26),
      description: 'Haircut',
      merchant: 'Local Salon',
      accountId: 'acc_cash',
      categoryId: 'cat_personal_misc',
    },
    {
      type: 'expense',
      amountPaise: 85000, // ₹850
      date: d(-27),
      description: 'Running t-shirt',
      merchant: 'Decathlon',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_shopping',
    },
  ];

  const recurringBills: CreateRecurringInput[] = [
    {
      name: 'Spotify Premium',
      amountPaise: 11900,
      cadence: 'monthly',
      nextDueDate: d(4),
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
      notes: 'Individual monthly plan',
    },
    {
      name: 'Jio Mobile Recharge',
      amountPaise: 29900,
      cadence: 'monthly',
      nextDueDate: d(8),
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
      notes: '2GB/day unlimited plan',
    },
    {
      name: 'Hostel Wi-Fi',
      amountPaise: 79900,
      cadence: 'monthly',
      nextDueDate: d(14),
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
      notes: 'ACT Fibernet 100 Mbps',
    },
    {
      name: 'Campus Gym',
      amountPaise: 60000,
      cadence: 'monthly',
      nextDueDate: d(21),
      accountId: 'acc_upi_bank',
      categoryId: 'cat_health',
    },
  ];

  const holdings: CreateHoldingInput[] = [
    {
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      isin: 'INE155A01022',
      quantity: 10,
      avgBuyPricePaise: 72050,
      currentPricePaise: 84500,
      investedPaise: 720500,
      currentValuePaise: 845000,
      dayChangePct: 1.42,
      notes: 'Groww equity holding',
    },
    {
      name: 'HDFC Bank',
      assetType: 'stock',
      symbol: 'HDFCBANK.NS',
      isin: 'INE040A01034',
      quantity: 5,
      avgBuyPricePaise: 158000,
      currentPricePaise: 174200,
      investedPaise: 790000,
      currentValuePaise: 871000,
      dayChangePct: 0.65,
      notes: 'Groww equity holding',
    },
    {
      name: 'Nifty 50 ETF (NIFTYBEES)',
      assetType: 'etf',
      symbol: 'NIFTYBEES.NS',
      isin: 'INF204KB14I2',
      quantity: 40,
      avgBuyPricePaise: 24500,
      currentPricePaise: 26850,
      investedPaise: 980000,
      currentValuePaise: 1074000,
      dayChangePct: 0.38,
      notes: 'Core index ETF',
    },
    {
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      symbol: '122639',
      isin: 'INF879O01027',
      quantity: 285.42,
      avgBuyPricePaise: 7850,
      currentPricePaise: 8840,
      investedPaise: 2240547,
      currentValuePaise: 2523113,
      dayChangePct: 0.24,
      notes: 'Monthly SIP mutual fund',
    },
  ];

  const debts: CreateDebtInput[] = [
    {
      personName: 'Aarav',
      direction: 'owed_to_me',
      amountPaise: 45000, // ₹450
      date: d(-3),
      dueDate: d(4),
      description: 'Swiggy biryani split',
      notes: 'Paid full bill on UPI',
    },
    {
      personName: 'Aarav',
      direction: 'owed_to_me',
      amountPaise: 12000, // ₹120
      date: d(-1),
      description: 'Auto rickshaw to metro',
    },
    {
      personName: 'Priya',
      direction: 'i_owe',
      amountPaise: 60000, // ₹600
      date: d(-2),
      dueDate: d(5),
      description: 'Movie & snacks tickets',
      notes: 'BookMyShow group booking',
    },
  ];

  return {
    upiOpeningBalancePaise: 350000, // ₹3,500 opening
    cashOpeningBalancePaise: 45000, // ₹450 opening
    savingsAccount: {
      id: 'acc_savings',
      name: 'Savings Vault',
      openingBalancePaise: 1200000, // ₹12,000 opening
    },
    transactions,
    recurringBills,
    holdings,
    debts,
  };
}
