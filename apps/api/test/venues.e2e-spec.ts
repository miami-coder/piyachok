import { bootstrapTestApp } from './helpers/test-app';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestUser } from './helpers/seed';

describe('Venues E2E', () => {
  let app: any;
  let ds: DataSource;
  let userToken: string;
  let adminToken: string;

  beforeAll(async () => {
    const result = await bootstrapTestApp();
    app = result.app;
    ds = result.module.get(DataSource);

    await createTestUser(ds, {
      email: 'owner@x.com',
      password: 'Password1',
      firstname: 'О',
      lastname: 'В',
    });
    await createTestUser(ds, {
      email: 'admin@x.com',
      password: 'Password1',
      firstname: 'A',
      lastname: 'S',
      roles: ['user', 'super_admin'],
    });

    // Входимо під власником
    const ownerLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'owner@x.com', password: 'Password1' });
    userToken = ownerLogin.body.accessToken;

    const adminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@x.com', password: 'Password1' });
    adminToken = adminLogin.body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('user creates a pending venue', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/venues')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        name: 'Тестовий заклад',
        address: 'вул. Хрещатик, 1',
        latitude: 50.45,
        longitude: 30.52,
        averageCheck: 500,
      })
      .expect(201);
    expect(res.body.data.status).toBe('pending');
    expect(res.body.data.id).toBeDefined();
  });

  it('public list does not include pending venues', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/venues')
      .expect(200);
    expect(res.body.data).toEqual([]);
  });

  it('admin approves pending venue', async () => {
    const pending = await request(app.getHttpServer())
      .get('/api/v1/admin/venues/pending')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const id = pending.body.data[0].id;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/venues/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const list = await request(app.getHttpServer())
      .get('/api/v1/venues')
      .expect(200);
    expect(list.body.data.some((v: any) => v.id === id)).toBe(true);
  });

  it('unauthenticated cannot create venue', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/venues')
      .send({ name: 'X', address: 'Y' })
      .expect(401);
  });

  it('non-owner non-admin cannot update venue', async () => {
    await createTestUser(ds, {
      email: 'stranger@x.com',
      password: 'Password1',
      firstname: 'S',
      lastname: 'T',
    });
    const sLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'stranger@x.com', password: 'Password1' });
    const sToken = sLogin.body.accessToken;

    const list = await request(app.getHttpServer())
      .get('/api/v1/venues')
      .expect(200);
    const venueId = list.body.data[0].id;

    await request(app.getHttpServer())
      .patch(`/api/v1/venues/${venueId}`)
      .set('Authorization', `Bearer ${sToken}`)
      .send({ name: 'hijack' })
      .expect(403);
  });

  // Регресія: PATCH лише з одним полем не має стирати координати і середній чек.
  it('PATCH with only description keeps coordinates and averageCheck', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/venues')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        name: 'Заклад для PATCH',
        address: 'вул. Часткова, 1',
        latitude: 50.4,
        longitude: 30.5,
        averageCheck: 400,
      })
      .expect(201);
    const id = created.body.data.id;

    await request(app.getHttpServer())
      .patch(`/api/v1/venues/${id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ description: 'Новий опис' })
      .expect(200);

    await request(app.getHttpServer())
      .post(`/api/v1/admin/venues/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const res = await request(app.getHttpServer())
      .get(`/api/v1/venues/${id}`)
      .expect(200);
    expect(res.body.data.description).toBe('Новий опис');
    expect(Number(res.body.data.latitude)).toBe(50.4);
    expect(Number(res.body.data.longitude)).toBe(30.5);
    expect(Number(res.body.data.averageCheck)).toBe(400);
  });

  // Регресія: параметри :lng/:lat у addSelect ST_Distance підставляються лише
  // коли вони вже зареєстровані в іменованих параметрах — без radiusKm TypeORM
  // лишав у SQL сире ST_MakePoint(:lng, :lat) → 500 від Postgres.
  it('sort=distance works with coordinates even without radiusKm', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/venues')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        name: 'Заклад поблизу',
        address: 'вул. Сортова, 1',
        latitude: 50.4,
        longitude: 30.5,
        averageCheck: 400,
      })
      .expect(201);
    const id = created.body.data.id;

    await request(app.getHttpServer())
      .post(`/api/v1/admin/venues/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    const res = await request(app.getHttpServer())
      .get('/api/v1/venues?sort=distance&lat=50.45&lng=30.52')
      .expect(200);
    expect(res.body.data.some((v: any) => v.id === id)).toBe(true);

    const withRadius = await request(app.getHttpServer())
      .get('/api/v1/venues?sort=distance&lat=50.45&lng=30.52&radiusKm=100')
      .expect(200);
    expect(withRadius.body.data.some((v: any) => v.id === id)).toBe(true);
  });

  // Регресія: список каталогу кешується на 60 с, видалення закладу не
  // скидало кеш — видалений заклад лишався в списку до закінчення TTL.
  it('видалений заклад одразу зникає з публічного списку', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/v1/venues')
      .set('Authorization', `Bearer ${userToken}`)
      .send({
        name: 'Заклад на видалення',
        address: 'вул. Кешова, 1',
        latitude: 50.4,
        longitude: 30.5,
        averageCheck: 300,
      })
      .expect(201);
    const id = created.body.data.id;
    await request(app.getHttpServer())
      .post(`/api/v1/admin/venues/${id}/approve`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(201);

    // двічі: другий запит гарантовано іде з кешу
    for (let i = 0; i < 2; i++) {
      const before = await request(app.getHttpServer())
        .get('/api/v1/venues')
        .expect(200);
      expect(before.body.data.some((v: any) => v.id === id)).toBe(true);
    }

    await request(app.getHttpServer())
      .delete(`/api/v1/venues/${id}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(204);

    const after = await request(app.getHttpServer())
      .get('/api/v1/venues')
      .expect(200);
    expect(after.body.data.some((v: any) => v.id === id)).toBe(false);
  });

  // Регресія: побайтове порівняння ставило назви з малої літери після всіх з великої.
  it('sort=name: алфавітний порядок без урахування регістру', async () => {
    for (const name of ['яблуко сорт', 'Бар сорт', 'аврора сорт']) {
      const created = await request(app.getHttpServer())
        .post('/api/v1/venues')
        .set('Authorization', `Bearer ${userToken}`)
        .send({
          name,
          address: 'вул. Алфавітна, 1',
          latitude: 50.4,
          longitude: 30.5,
          averageCheck: 100,
        })
        .expect(201);
      await request(app.getHttpServer())
        .post(`/api/v1/admin/venues/${created.body.data.id}/approve`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(201);
    }

    const res = await request(app.getHttpServer())
      .get('/api/v1/venues?sort=name&limit=50')
      .expect(200);
    const names = res.body.data
      .map((v: any) => v.name)
      .filter((n: string) => n.endsWith(' сорт'));
    expect(names).toEqual(['аврора сорт', 'Бар сорт', 'яблуко сорт']);
  });
});
