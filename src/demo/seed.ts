export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  invoice_date: string;
  due_date?: string;
  currency: string;
  invoice_type: string | null;
  source: string;
  supplier: {
    name: string;
    gstin: string | null;
  };
  buyer: {
    name: string | null;
  };
  items: Array<{
    name: string;
    quantity: number | null;
    unit: string | null;
    unit_price: number | null;
    unit_price_incl_tax?: number | null;
    taxable_value?: number | null;
    tax_rate?: number | null;
    total?: number | null;
  }>;
  financials: {
    subtotal?: number | null;
    discount?: number | null;
    taxable_amount: number | null;
    tax_amount?: number | null;
    cgst?: number | null;
    sgst?: number | null;
    igst?: number | null;
    grand_total: number;
  };
  payment: {
    status: string;
  };
  audit: {
    status: string;
    findings: string[];
    potential_loss: number | null;
  };
  missing_fields: string[];
  synthetic?: boolean;
}

export function seedDemoInvoices(): InvoiceRecord[] {
  const names = [
    'Apex Steel Works',
    'Meridian Office Co.',
    'Northern Logistics',
    'Greenline Packaging',
    'Vertex Industrial',
  ];
  const products = [
    'Steel rods',
    'Printer paper',
    'Freight services',
    'Packaging boxes',
    'Machine parts',
  ];
  const sources = ['manual', 'gmail', 'bulk'];
  const paymentStatuses = ['paid', 'pending', 'unknown'];

  const rows: InvoiceRecord[] = [];
  for (let i = 0; i < 18; i++) {
    const amount = 18000 + i * 3200;
    let status = 'verified';
    let finding = '';
    if (i === 2) {
      status = 'warning';
      finding = 'Invoice number matches another supplier invoice; review before payment.';
    }
    if (i === 8) {
      status = 'critical';
      finding = 'Recorded total differs from calculated line total.';
    }
    let invoiceNumber = `INV-2026-${String(i + 1).padStart(3, '0')}`;
    if (i === 2) {
      invoiceNumber = 'INV-2026-002';
    }
    const month = String(1 + (i % 12)).padStart(2, '0');
    const day = String(1 + (i % 27)).padStart(2, '0');

    rows.push({
      id: `demo-${String(i + 1).padStart(2, '0')}`,
      invoice_number: invoiceNumber,
      invoice_date: `2026-${month}-${day}`,
      currency: 'INR',
      invoice_type: 'purchase',
      source: sources[i % 3],
      supplier: { name: names[i % 5], gstin: null },
      buyer: { name: 'Demo Manufacturing' },
      items: [
        {
          name: products[i % 5],
          quantity: 100,
          unit: 'unit',
          unit_price: amount / 118,
          taxable_value: amount / 1.18,
          tax_rate: 18,
          total: amount,
        },
      ],
      financials: {
        grand_total: amount,
        taxable_amount: amount / 1.18,
        cgst: (amount * 0.09) / 1.18,
        sgst: (amount * 0.09) / 1.18,
      },
      payment: { status: paymentStatuses[i % 3] },
      audit: {
        status,
        findings: [finding],
        potential_loss: i === 8 ? 3200 : 0,
      },
      missing_fields: ['supplier.gstin', 'due_date'],
      synthetic: true,
    });
  }
  return rows;
}
