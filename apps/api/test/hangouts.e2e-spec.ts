import { bootstrapTestApp } from './helpers/test-app';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestUser } from './helpers/seed';

describe('Hangouts E2E', () => {
  let app: any;
  let ds: DataSource;
  let creatorToken: string;
  let hangoutId: string;
  let venueId: string;
  const futureDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  })();

  beforeAll(async () => {
    const result = await bootstrapTestApp();
    app = result.app;
    ds = result.module.get(DataSource);

    await createTestUser(ds, {
      email: 'hcreator@x.com',
      password: 'Password1',
      firstname: 'Г',
      lastname: 'К',
      roles: ['user', 'venue_admin'],
    });
    creatorToken = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'hcreator@x.com', password: 'Password1' })
    ).body.accessToken;

    // Автору пиячка потрібен заклад, до якого можна його прив'язати
    const venue = await request(app.getHttpServer())
      .post('/api/v1/venues')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        name: 'Заклад для пиячка',
        address: 'вул. Зустрічна, 12',
        latitude: 50.45,
        longitude: 30.52,
        averageCheck: 250,
      });
    venueId = venue.body.data.id;
    // фікстура: під новими правилами пиячок — лише на approved-закладі
    await ds.query(`UPDATE venues SET status='approved' WHERE id = $1`, [
      venueId,
    ]);

    const hangout = await request(app.getHttpServer())
      .post(`/api/v1/venues/${venueId}/hangouts`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        date: futureDate,
        time: '19:30',
        purpose: 'Зустріч для обговорення нових ідей проєкту',
        groupSize: 4,
      })
      .expect(201);
    hangoutId = hangout.body.data.id;
  });

  afterAll(async () => {
    await app.close();
  });

  async function joinAs(email: string, expected: number, id = hangoutId) {
    const token = (
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'Password1' })
    ).body.accessToken;
    return request(app.getHttpServer())
      .post(`/api/v1/hangouts/${id}/join`)
      .set('Authorization', `Bearer ${token}`)
      .expect(expected);
  }

  it('creator is a participant and hangout is open', async () => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/hangouts/${hangoutId}`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .expect(200);
    expect(res.body.data.status).toBe('open');
    expect(res.body.data.participants.length).toBe(1);
  });

  it('two joins keep the hangout open', async () => {
    await createTestUser(ds, {
      email: 'hjoin1@x.com',
      password: 'Password1',
      firstname: 'Д',
      lastname: '1',
    });
    await createTestUser(ds, {
      email: 'hjoin2@x.com',
      password: 'Password1',
      firstname: 'Д',
      lastname: '2',
    });

    const r1 = await joinAs('hjoin1@x.com', 201);
    expect(r1.body.data.status).toBe('open');
    const r2 = await joinAs('hjoin2@x.com', 201);
    expect(r2.body.data.status).toBe('open');
  });

  it('third join fills the hangout', async () => {
    await createTestUser(ds, {
      email: 'hjoin3@x.com',
      password: 'Password1',
      firstname: 'Д',
      lastname: '3',
    });
    const r = await joinAs('hjoin3@x.com', 201);
    expect(r.body.data.status).toBe('filled');
  });

  it('further join is rejected with 409', async () => {
    await createTestUser(ds, {
      email: 'hjoin4@x.com',
      password: 'Password1',
      firstname: 'Д',
      lastname: '4',
    });
    await joinAs('hjoin4@x.com', 409);
  });

  it('creator can cancel the hangout', async () => {
    const res = await request(app.getHttpServer())
      .post(`/api/v1/hangouts/${hangoutId}/cancel`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .expect(201);
    expect(res.body.data.status).toBe('cancelled');
  });

  it('видалення закладу закриває його заявки, ховає зі списку й блокує join', async () => {
    const again = await request(app.getHttpServer())
      .post(`/api/v1/venues/${venueId}/hangouts`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({
        date: futureDate,
        time: '20:30',
        purpose: 'Зустріч у закладі, який згодом видалять',
        groupSize: 3,
      })
      .expect(201);
    const id = again.body.data.id;
    await request(app.getHttpServer())
      .delete(`/api/v1/venues/${venueId}`)
      .set('Authorization', `Bearer ${creatorToken}`)
      .expect(204);

    const [row] = await ds.query(`SELECT status FROM hangouts WHERE id = $1`, [
      id,
    ]);
    expect(row.status).toBe('cancelled');
    const list = await request(app.getHttpServer())
      .get(`/api/v1/hangouts?venueId=${venueId}`)
      .expect(200);
    expect(list.body.data).toHaveLength(0);
    // join навіть до «живої» заявки на видалений заклад — 404
    await ds.query(`UPDATE hangouts SET status='open' WHERE id = $1`, [id]);
    await joinAs('hjoin4@x.com', 404, id);
  });
});
