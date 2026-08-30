import { Test, TestingModule } from '@nestjs/testing';
import { MongooseModule } from '@nestjs/mongoose';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AuthModule } from '../src/auth/auth.module';
import { UsersModule } from '../src/users/users.module';
import { ContactsModule } from '../src/contacts/contacts.module';
import { DealsModule } from '../src/deals/deals.module';
import { DashboardModule } from '../src/dashboard/dashboard.module';
import { startTestDb } from './test-db';

describe('Auth + RBAC + Dashboard (integration, real in-memory MongoDB)', () => {
  let testDb: Awaited<ReturnType<typeof startTestDb>>;
  let app: INestApplication;

  beforeAll(async () => {
    testDb = await startTestDb();
    process.env.JWT_SECRET = 'test-secret';

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        MongooseModule.forRoot(testDb.uri),
        AuthModule,
        UsersModule,
        ContactsModule,
        DealsModule,
        DashboardModule,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await testDb.stop();
  });

  async function registerAndLogin(email: string, role: 'admin' | 'sales_rep' = 'sales_rep') {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      email,
      password: 'password123',
      name: 'Test User',
      role,
    });
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: 'password123' });
    return res.body.accessToken as string;
  }

  it('registers and logs in a user, returning a usable JWT', async () => {
    const res = await request(app.getHttpServer()).post('/api/auth/register').send({
      email: 'alice@example.com',
      password: 'password123',
      name: 'Alice',
    });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.user.email).toBe('alice@example.com');

    const login = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'alice@example.com', password: 'password123' });
    expect(login.status).toBe(201);
    expect(login.body.accessToken).toBeDefined();
  });

  it('rejects login with a wrong password', async () => {
    await request(app.getHttpServer()).post('/api/auth/register').send({
      email: 'bob@example.com',
      password: 'password123',
      name: 'Bob',
    });
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'bob@example.com', password: 'wrong-password' });
    expect(res.status).toBe(401);
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app.getHttpServer()).get('/api/contacts');
    expect(res.status).toBe(401);
  });

  it('a sales_rep cannot see another sales_rep\'s deals, but an admin can see all deals', async () => {
    const repAToken = await registerAndLogin('repA@example.com', 'sales_rep');
    const repBToken = await registerAndLogin('repB@example.com', 'sales_rep');
    const adminToken = await registerAndLogin('admin@example.com', 'admin');

    const contactRes = await request(app.getHttpServer())
      .post('/api/contacts')
      .set('Authorization', `Bearer ${repAToken}`)
      .send({ name: 'Contact A', email: 'contacta@example.com' });
    expect(contactRes.status).toBe(201);

    const dealRes = await request(app.getHttpServer())
      .post('/api/deals')
      .set('Authorization', `Bearer ${repAToken}`)
      .send({ title: 'Deal owned by rep A', contactId: contactRes.body._id, valueCents: 100000 });
    expect(dealRes.status).toBe(201);
    const dealId = dealRes.body._id;

    // Rep B cannot fetch rep A's deal directly.
    const forbidden = await request(app.getHttpServer())
      .get(`/api/deals/${dealId}`)
      .set('Authorization', `Bearer ${repBToken}`);
    expect(forbidden.status).toBe(403);

    // Rep B's own deal list does not include rep A's deal.
    const repBList = await request(app.getHttpServer())
      .get('/api/deals')
      .set('Authorization', `Bearer ${repBToken}`);
    expect(repBList.body.find((d: any) => d._id === dealId)).toBeUndefined();

    // Admin sees it.
    const adminList = await request(app.getHttpServer())
      .get('/api/deals')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminList.body.find((d: any) => d._id === dealId)).toBeDefined();
  });

  it('transitioning a deal via the API updates the dashboard summary totals', async () => {
    const token = await registerAndLogin('dashrep@example.com', 'sales_rep');

    const contactRes = await request(app.getHttpServer())
      .post('/api/contacts')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Dash Contact' });

    const dealRes = await request(app.getHttpServer())
      .post('/api/deals')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Dashboard Deal', contactId: contactRes.body._id, valueCents: 250000 });
    const dealId = dealRes.body._id;

    let summary = await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    expect(summary.body.byStage.new.count).toBeGreaterThanOrEqual(1);

    const transition = await request(app.getHttpServer())
      .post(`/api/deals/${dealId}/transition`)
      .set('Authorization', `Bearer ${token}`)
      .send({ stage: 'contacted' });
    expect(transition.status).toBe(201);
    expect(transition.body.stage).toBe('contacted');

    summary = await request(app.getHttpServer())
      .get('/api/dashboard/summary')
      .set('Authorization', `Bearer ${token}`);
    expect(summary.body.byStage.contacted.totalValueCents).toBeGreaterThanOrEqual(250000);

    // Illegal transition via the API surfaces as 409, not a 500 or silent success.
    const illegal = await request(app.getHttpServer())
      .post(`/api/deals/${dealId}/transition`)
      .set('Authorization', `Bearer ${token}`)
      .send({ stage: 'won' });
    expect(illegal.status).toBe(409);
  });
});
