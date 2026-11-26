import { ExecutionContext, INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Request } from 'express';
import { Server } from 'http';
import request from 'supertest';
import { AllExceptionsFilter } from './filters/all-exceptions.filter';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PermissionsGuard } from './guards/permissions.guard';
import { NewsController } from '../modules/news/news.controller';
import { NewsService } from '../modules/news/news.service';
import { ReviewsController } from '../modules/reviews/reviews.controller';
import { ReviewsService } from '../modules/reviews/reviews.service';
import { VenuesCatalogService } from '../modules/venues/venues-catalog.service';
import { VenueTaxonomyService } from '../modules/venues/venues-taxonomy.service';
import { VenuesController } from '../modules/venues/venues.controller';
import { VenuesService } from '../modules/venues/venues.service';

const LIMIT = 5 * 1024 * 1024;
const ID = '11111111-1111-4111-8111-111111111111';

describe('Ліміт розміру файлу на завантаженні', () => {
  let app: INestApplication;
  const venues = { uploadPhoto: jest.fn().mockResolvedValue({}) };
  const news = { uploadPhoto: jest.fn().mockResolvedValue({}) };
  const reviews = { create: jest.fn().mockResolvedValue({}) };

  beforeAll(async () => {
    const pass = {
      canActivate: (ctx: ExecutionContext) => {
        ctx.switchToHttp().getRequest<Request>().user = { sub: 'u1' };
        return true;
      },
    };
    const controllers: Type[] = [
      VenuesController,
      NewsController,
      ReviewsController,
    ];
    const module = await Test.createTestingModule({
      controllers,
      providers: [
        { provide: VenuesService, useValue: venues },
        { provide: VenuesCatalogService, useValue: {} },
        { provide: VenueTaxonomyService, useValue: {} },
        { provide: NewsService, useValue: news },
        { provide: ReviewsService, useValue: reviews },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(pass)
      .overrideGuard(PermissionsGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  describe.each([
    ['фото закладу', `/venues/${ID}/photos`, 'file', venues.uploadPhoto],
    ['фото новини', `/news/${ID}/photo`, 'file', news.uploadPhoto],
    ['фото чека', `/venues/${ID}/reviews`, 'checkPhoto', reviews.create],
  ])('%s', (_name, url, field, handler) => {
    const upload = (size: number) =>
      request(app.getHttpServer() as Server)
        .post(url)
        .attach(field, Buffer.alloc(size), 'a.png');

    it('понад 5 МБ відсікається ще до сервісу', async () => {
      const res = await upload(LIMIT + 1);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'BAD_REQUEST',
          message: 'Файл завеликий (максимум 5 МБ)',
        },
      });
      expect(handler).not.toHaveBeenCalled();
    });

    it('рівно 5 МБ доходить до сервісу', async () => {
      await upload(LIMIT).expect(201);
      expect(handler).toHaveBeenCalled();
    });
  });
});
