import type { Page } from '@playwright/test';
import { catalog } from '../../src/lib/catalog';
// Isključivo browser fixture: nije uključen u aplikaciju niti daje pristup stvarnoj bazi.
export const fixtureUser = '11111111-1111-4111-8111-111111111111';
export const fixtureServices = catalog.map((s, i) => ({
  ...s,
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  price_cents: 2501,
  split_enabled: true,
  split_min_cents: 200,
  delivery_days: 3,
  created_at: '2026-10-01T10:00:00Z',
}));
export const fixtureOrders = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    number: 'FP-TEST-001',
    title: 'Testna prezentacija',
    description: 'Isključivo testni opis narudžbe za browser provjere.',
    status: 'in_progress',
    total_cents: 2501,
    paid_cents: 1251,
    payment_model: 'split',
    due_at: '2026-12-01T10:00:00Z',
    created_at: '2026-10-20T10:00:00Z',
    user_id: fixtureUser,
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    number: 'FP-TEST-002',
    title: 'Testni dokument',
    description: 'Isključivo testni dokument za provjeru prikaza.',
    status: 'final_pending',
    total_cents: 2501,
    paid_cents: 1251,
    payment_model: 'split',
    due_at: '2026-12-01T10:00:00Z',
    created_at: '2026-10-19T10:00:00Z',
    user_id: fixtureUser,
  },
];
export async function workspaceFixture(
  page: Page,
  {
    admin = false,
    empty = false,
    fail = false,
    stripe = false,
    signedIn = true,
  }: {
    admin?: boolean;
    empty?: boolean;
    fail?: boolean;
    stripe?: boolean;
    signedIn?: boolean;
  } = {},
) {
  const expiry = Math.floor(Date.now() / 1000) + 3600;
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = {
    id: fixtureUser,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'test@example.invalid',
    user_metadata: { first_name: 'Test', last_name: 'Korisnik' },
    app_metadata: { provider: 'email' },
    created_at: '2026-10-01T10:00:00Z',
  };
  if (signedIn)
    await page.addInitScript(
      (session) => localStorage.setItem('sb-127-auth-token', JSON.stringify(session)),
      {
        access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: fixtureUser, role: 'authenticated', exp: expiry })}.test-signature`,
        refresh_token: 'test-only-refresh-token',
        expires_in: 3600,
        expires_at: expiry,
        token_type: 'bearer',
        user,
      },
    );
  let items = empty
    ? []
    : [
        {
          id: 'cart-test',
          service_id: fixtureServices[0].id,
          quantity: 1,
          services: fixtureServices[0],
        },
      ];
  const adminTables: Record<string, Record<string, unknown>[]> = {
    site_settings: [
      {
        id: true,
        platform_name: 'FormaPoint',
        stripe_enabled: stripe,
        bank_enabled: false,
        maintenance: !stripe,
        contact_phone: '+385 1 000 000',
        public_contact_email: 'kontakt@example.invalid',
        facebook_url: '',
        instagram_url: '',
        linkedin_url: '',
        whatsapp_community_url: null,
        payment_icons: {},
        cancellation_days: null,
        final_payment_days: null,
        policies_approved: false,
        created_at: '2026-10-01T10:00:00Z',
      },
    ],
    business_settings: [
      {
        id: true,
        legal_name: 'Testni obrt',
        address: '',
        contact_email: '',
        tax_status: '',
        notification_email: null,
        payment_recipient: null,
        iban: null,
        bank_name: null,
        payment_phone: null,
        created_at: '2026-10-01T10:00:00Z',
      },
    ],
    profiles: [
      {
        id: fixtureUser,
        first_name: 'Test',
        last_name: 'Korisnik',
        phone: '',
        marketing_consent: false,
      },
    ],
    notification_preferences: [{ user_id: fixtureUser, email_enabled: true }],
    service_categories: [...new Set(fixtureServices.map((s) => s.category))].map((name, i) => ({
      id: String(i),
      name,
      created_at: '2026-10-01T10:00:00Z',
    })),
    content_pages: [],
    portfolio_items: [],
    newsletter_templates: [],
    newsletter_subscribers: [],
    newsletter_campaigns: [],
    newsletter_deliveries: [],
    promo_codes: [],
    payment_methods: ['visa', 'mastercard'].map((code, i) => ({
      id: `payment-method-${i}`,
      code,
      name: i === 0 ? 'Visa' : 'Mastercard',
      provider: 'stripe',
      enabled: true,
      verified: true,
      icon_url: null,
      created_at: '2026-10-01T10:00:00Z',
    })),
  };
  const uploadedIcons = new Map<string, Buffer>();
  await page.route('http://127.0.0.1:54321/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const table = url.pathname.split('/').at(-1) || '';
    const headers = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      'Content-Type': 'application/json',
    };
    if (url.pathname === '/rest/v1/rpc/registration_profile_ready') {
      await route.fulfill({ json: true, headers });
      return;
    }
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/public/payment-icons/')) {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        body:
          uploadedIcons.get(url.pathname.replace('/object/public/', '/object/')) || Buffer.alloc(0),
      });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/payment-icons/')) {
      const data = await new Response(request.postDataBuffer(), {
        headers: { 'Content-Type': request.headers()['content-type'] },
      }).formData();
      const image = [...data.values()].find((v) => typeof v !== 'string') as File;
      uploadedIcons.set(url.pathname, Buffer.from(await image.arrayBuffer()));
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({ Key: url.pathname.split('/object/')[1], Id: 'test-icon' }),
      });
      return;
    }
    if (table === 'set_payment_icon') {
      const body = request.postDataJSON();
      const icons = adminTables.site_settings[0].payment_icons as Record<string, string>;
      if (body.p_url === null) delete icons[body.p_method];
      else icons[body.p_method] = body.p_url;
      await route.fulfill({ status: 200, headers, body: 'null' });
      return;
    }
    if (url.pathname.includes('/auth/v1/')) {
      await route.fulfill({ status: 200, headers, body: JSON.stringify({ user }) });
      return;
    }
    if (table === 'configure_bank_method') {
      const enabled = request.postDataJSON().p_enabled;
      let method = adminTables.payment_methods.find((m) => m.code === 'iban');
      if (!method) {
        method = {
          id: crypto.randomUUID(),
          code: 'iban',
          name: 'IBAN',
          provider: 'bank',
          enabled: false,
          verified: true,
          icon_url: null,
          created_at: '2026-10-01T10:00:00Z',
        };
        adminTables.payment_methods.push(method);
      }
      method.enabled = enabled;
      adminTables.site_settings[0].bank_enabled = enabled;
      await route.fulfill({ status: 200, headers, json: null });
      return;
    }
    if (table === 'price_schedule_health') {
      await route.fulfill({ json: { worker_ready: true, changes: [] } });
      return;
    }
    if (table === 'refresh_service_prices') {
      await route.fulfill({ json: 0 });
      return;
    }
    if (table === 'checkout_options') {
      await route.fulfill({
        status: 200,
        headers,
        json: {
          card: stripe,
          google_pay: false,
          apple_pay: false,
          bank: adminTables.site_settings[0].bank_enabled === true,
        },
      });
      return;
    }
    if (table === 'cart_pricing') {
      const total = items.reduce(
        (sum, item) => sum + item.quantity * (item.services?.price_cents || 0),
        0,
      );
      await route.fulfill({
        status: 200,
        headers,
        json: { subtotal: total, discount: 0, total, split: true, count: items.length },
      });
      return;
    }
    if (table === 'cart_clear') {
      items = [];
      await route.fulfill({ status: 200, headers, json: null });
      return;
    }
    if (table === 'cart_add') {
      const value = request.postDataJSON();
      const item = items.find((i) => i.service_id === value.p_service);
      if (item) item.quantity += value.p_quantity;
      else {
        const service = fixtureServices.find((s) => s.id === value.p_service)!;
        items.push({
          id: crypto.randomUUID(),
          cart_id: 'cart-test',
          service_id: service.id,
          quantity: value.p_quantity,
          services: service,
        });
      }
      await route.fulfill({ status: 200, headers, json: null });
      return;
    }
    if (table === 'cart_set') {
      const value = request.postDataJSON();
      if (value.p_quantity === 0) items = items.filter((i) => i.service_id !== value.p_service);
      else {
        const item = items.find((i) => i.service_id === value.p_service);
        if (item) item.quantity = value.p_quantity;
      }
      await route.fulfill({ status: 200, headers, body: 'null' });
      return;
    }
    if (fail && !['user_roles', 'site_settings'].includes(table)) {
      await route.fulfill({
        status: 500,
        headers,
        body: JSON.stringify({ message: 'Testna pogreška API-ja' }),
      });
      return;
    }
    if (table === 'admin-tools') {
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({ email_configured: false, invites_available: false }),
      });
      return;
    }
    if (table === 'admin_summary') {
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({
          users: 12,
          messages_month: 8,
          inquiries_week: 3,
          revenue_month: 1251,
        }),
      });
      return;
    }
    if (table === 'discount_banner') {
      await route.fulfill({ status: 200, headers, body: 'null' });
      return;
    }
    if (table === 'admin_users') {
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify([
          {
            id: fixtureUser,
            first_name: 'Test',
            last_name: 'Korisnik',
            email: user.email,
            roles: ['ADMIN'],
            order_count: 2,
            created_at: user.created_at,
          },
        ]),
      });
      return;
    }
    if (table in adminTables) {
      const rows = adminTables[table];
      const matches = (row: Record<string, unknown>) =>
        [...url.searchParams.entries()].every(
          ([key, value]) => !value.startsWith('eq.') || String(row[key]) === value.slice(3),
        );
      if (request.method() === 'POST') {
        const value = request.postDataJSON();
        rows.unshift({
          id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          scan_status: 'linked',
          ...value,
        });
      }
      if (request.method() === 'PATCH')
        for (const row of rows.filter(matches)) Object.assign(row, request.postDataJSON());
      if (request.method() === 'DELETE') adminTables[table] = rows.filter((row) => !matches(row));
      const result = adminTables[table].filter(matches);
      await route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify(
          request.headers()['accept']?.includes('vnd.pgrst.object') ? result[0] || null : result,
        ),
      });
      return;
    }
    const tables: Record<string, unknown> = {
      user_roles: [{ user_id: fixtureUser, role: admin ? 'ADMIN' : 'CUSTOMER' }],
      services: fixtureServices,
      site_settings: {
        stripe_enabled: stripe,
        maintenance: !stripe,
        created_at: '2026-10-01T10:00:00Z',
      },
      orders: empty ? [] : fixtureOrders,
      cart_items: items,
      payments: empty
        ? []
        : [
            {
              id: 'payment-test',
              order_id: fixtureOrders[0].id,
              amount_cents: 1251,
              refunded_cents: 0,
              fee_cents: 42,
              provider: 'stripe',
              status: 'succeeded',
              created_at: '2026-10-20T10:00:00Z',
            },
          ],
      order_messages: [],
      order_files: [],
      audit_logs: [],
      notifications: [],
    };
    let data = tables[table] ?? [];
    const id = url.searchParams.get('id');
    if (id && Array.isArray(data)) data = data.filter((x) => x.id === id.replace('eq.', ''));
    if (table === 'site_settings' && !request.headers()['accept']?.includes('vnd.pgrst.object'))
      data = [data];
    await route.fulfill({ status: 200, headers, body: JSON.stringify(data) });
  });
}
