import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Like } from 'typeorm';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { NewsService } from './news.service';
import { News, NewsCategory, NewsStatus } from './entities/news.entity';
import { VenuesService } from '../venues/venues.service';
import { PermissionsService } from '../rbac/permissions.service';
import { makePermsMock } from '../../testing/permissions-mock';
import { FileStorageService } from '../../common/services/file-storage.service';

describe('NewsService', () => {
  let service: NewsService;
  let news: any;
  let venues: any;
  let perms: any;

  beforeEach(async () => {
    news = {
      create: jest.fn((x) => x),
      save: jest.fn().mockImplementation((x) => Promise.resolve(x)),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      }),
    };
    venues = { findOneOrThrow: jest.fn() };
    perms = makePermsMock();
    const module = await Test.createTestingModule({
      providers: [
        NewsService,
        { provide: getRepositoryToken(News), useValue: news },
        { provide: VenuesService, useValue: venues },
        { provide: PermissionsService, useValue: perms },
        {
          provide: FileStorageService,
          useValue: { save: jest.fn() },
        },
      ],
    }).compile();
    service = module.get(NewsService);
  });

  it('createForVenue allows owner', async () => {
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u1' });
    await service.createForVenue('u1', 'v1', {
      category: NewsCategory.Promo,
      title: 'Акція!',
      content: 'Деталі акції тут',
    });
    expect(news.save).toHaveBeenCalled();
  });

  it('createForVenue forbids non-owner without perm', async () => {
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u2' });
    perms.hasPermission.mockResolvedValueOnce(false);
    await expect(
      service.createForVenue('u1', 'v1', {
        category: NewsCategory.Promo,
        title: 'Акція!',
        content: 'Деталі акції тут',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('createGlobal does not require venue', async () => {
    const r = await service.createGlobal({
      category: NewsCategory.General,
      title: 'Загальна новина',
      content: 'Щось сталось у місті',
    });
    expect(r.venueId).toBeNull();
  });

  it('update дозволяє власнику закладу новини', async () => {
    news.findOne.mockResolvedValueOnce({ id: 'n1', venueId: 'v1' });
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u1' });
    await service.update('n1', 'u1', { title: 'Оновлено' });
    expect(news.save).toHaveBeenCalled();
  });

  it('update забороняє чужу новину без news:manage:any', async () => {
    news.findOne.mockResolvedValueOnce({ id: 'n1', venueId: 'v1' });
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u2' });
    perms.hasPermission.mockResolvedValueOnce(false);
    await expect(
      service.update('n1', 'u1', { title: 'Оновлено' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('update глобальної новини вимагає news:manage:any', async () => {
    news.findOne.mockResolvedValueOnce({ id: 'n1', venueId: null });
    perms.hasPermission.mockResolvedValueOnce(false);
    await expect(
      service.update('n1', 'u1', { title: 'Оновлено' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('softDelete забороняє чужу новину без news:manage:any', async () => {
    news.findOne.mockResolvedValueOnce({ id: 'n1', venueId: 'v1' });
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u2' });
    perms.hasPermission.mockResolvedValueOnce(false);
    await expect(service.softDelete('n1', 'u1')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('softDelete дозволяє суперадміну', async () => {
    news.findOne.mockResolvedValueOnce({
      id: 'n1',
      venueId: 'v1',
      status: NewsStatus.Published,
    });
    venues.findOneOrThrow.mockResolvedValueOnce({ ownerId: 'u2' });
    perms.hasPermission.mockResolvedValueOnce(true);
    const r = await service.softDelete('n1', 'u1');
    expect(r.status).toBe(NewsStatus.Archived);
  });

  it('softDelete глобальної новини дозволено власнику news:manage:any', async () => {
    news.findOne.mockResolvedValueOnce({
      id: 'n1',
      venueId: null,
      status: NewsStatus.Published,
    });
    perms.hasPermission.mockResolvedValueOnce(true);
    const r = await service.softDelete('n1', 'u1');
    expect(r.status).toBe(NewsStatus.Archived);
  });

  it('listAdmin без status не фільтрує статус', async () => {
    const qb = news.createQueryBuilder();
    await service.listAdmin({ page: 1, limit: 20 });
    expect(qb.where).not.toHaveBeenCalled();
  });

  it('listAdmin зі status фільтрує ним', async () => {
    const qb = news.createQueryBuilder();
    await service.listAdmin({ page: 1, limit: 20, status: NewsStatus.Draft });
    expect(qb.where).toHaveBeenCalledWith('n.status = :status', {
      status: NewsStatus.Draft,
    });
  });
});

describe('NewsService — видимість новин і «просунутий» прапор', () => {
  let service: NewsService;
  let news: any;
  let venues: any;
  let perms: any;

  beforeEach(async () => {
    news = {
      create: jest.fn((x) => x),
      save: jest.fn((x) => Promise.resolve(x)),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
      }),
    };
    venues = {
      findOneOrThrow: jest.fn(),
      // Спільна перевірка venues.service: несхвалений/неіснуючий = 404.
      findByIdApprovedOrThrow: jest
        .fn()
        .mockRejectedValue(new NotFoundException('Новину не знайдено')),
    };
    perms = makePermsMock();
    perms.hasPermission.mockResolvedValue(false);
    const module = await Test.createTestingModule({
      providers: [
        NewsService,
        { provide: getRepositoryToken(News), useValue: news },
        { provide: VenuesService, useValue: venues },
        { provide: PermissionsService, useValue: perms },
        { provide: FileStorageService, useValue: { save: jest.fn() } },
      ],
    }).compile();
    service = module.get(NewsService);
  });

  it('getPublic archived-новини → 404', async () => {
    news.findOne.mockResolvedValueOnce({ id: 'n1', status: 'archived' });
    await expect(service.getPublic('n1')).rejects.toThrow(NotFoundException);
  });

  it('getPublic новини Published схованого закладу (pending) → 404', async () => {
    news.findOne.mockResolvedValueOnce({
      id: 'n1',
      status: 'published',
      venueId: 'v1',
    });
    venues.findByIdApprovedOrThrow.mockRejectedValueOnce(
      new NotFoundException('Новину не знайдено'),
    );
    await expect(service.getPublic('n1')).rejects.toThrow(NotFoundException);
  });

  it('getPublic Published новини approved закладу — ок', async () => {
    news.findOne.mockResolvedValueOnce({
      id: 'n1',
      status: 'published',
      venueId: 'v1',
    });
    venues.findByIdApprovedOrThrow.mockResolvedValueOnce({
      id: 'v1',
      status: 'approved',
    });
    await expect(service.getPublic('n1')).resolves.toBeDefined();
  });

  it('create від юзера без news:manage:any: isPromoted=true → false', async () => {
    venues.findOneOrThrow.mockResolvedValueOnce({ id: 'v1', ownerId: 'u1' });
    const n = await service.createForVenue('u1', 'v1', {
      title: 't',
      content: 'b',
      category: NewsCategory.General,
      isPromoted: true,
    } as any);
    expect(n.isPromoted).toBe(false);
  });

  it('create глобальної новини (адмін-роут) — isPromoted зберігається', async () => {
    const n = await service.createGlobal({
      title: 't',
      content: 'b',
      category: NewsCategory.General,
      isPromoted: true,
    } as any);
    expect(n.isPromoted).toBe(true);
  });

  it('update юзером без права не міняє існуючий isPromoted', async () => {
    news.findOne.mockResolvedValueOnce({
      id: 'n1',
      status: 'published',
      venueId: 'v1',
      isPromoted: true,
    });
    venues.findOneOrThrow.mockResolvedValueOnce({
      id: 'v1',
      ownerId: 'u1',
      status: 'approved',
    });
    await service.update('n1', 'u1', { isPromoted: false } as any);
    expect(news.save).toHaveBeenCalledWith(
      expect.objectContaining({ isPromoted: true }),
    );
  });
});

describe('NewsService.listPublic — фільтр схованого закладу', () => {
  let service: NewsService;
  let news: any;
  let venues: any;
  let perms: any;

  beforeEach(async () => {
    news = {
      save: jest.fn(),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(),
    };
    venues = { findOneOrThrow: jest.fn() };
    perms = makePermsMock();
    perms.hasPermission.mockResolvedValue(false);
    const module = await Test.createTestingModule({
      providers: [
        NewsService,
        { provide: getRepositoryToken(News), useValue: news },
        { provide: VenuesService, useValue: venues },
        { provide: PermissionsService, useValue: perms },
        { provide: FileStorageService, useValue: { save: jest.fn() } },
      ],
    }).compile();
    service = module.get(NewsService);
  });

  it('список: схований заклад відфільтрований — фільтр через venue-релішен у leftJoin', async () => {
    const chain = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    news.createQueryBuilder.mockReturnValueOnce(chain);
    await service.listPublic({ venueId: 'v-pending' });
    // фільтр статусу закладу йде через релішен, а не EXISTS-підзапит
    expect(chain.leftJoin).toHaveBeenCalledWith('n.venue', 'v');
    const andWhereCalls = chain.andWhere.mock.calls.map((c) => c[0]);
    expect(
      andWhereCalls.some((sql) => sql.includes('v.status = :approved')),
    ).toBe(true);
  });

  it('список: глобальні новини (venueId NULL) лишаються видимими — IS NULL у фільтрі', async () => {
    const chain = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    news.createQueryBuilder.mockReturnValueOnce(chain);
    await service.listPublic({});
    const andWhereCalls = chain.andWhere.mock.calls.map((c) => c[0]);
    expect(andWhereCalls.some((sql) => sql.includes('IS NULL'))).toBe(true);
  });
});

describe('NewsService.listMine — власник бачить свої новини', () => {
  it('список новин усіх своїх закладів — незалежно від статусу закладу', async () => {
    let chain: any;
    const news = {
      save: jest.fn(),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => {
        chain = {
          where: jest.fn().mockReturnThis(),
          andWhere: jest.fn().mockReturnThis(),
          orderBy: jest.fn().mockReturnThis(),
          addOrderBy: jest.fn().mockReturnThis(),
          leftJoin: jest.fn().mockReturnThis(),
          skip: jest.fn().mockReturnThis(),
          take: jest.fn().mockReturnThis(),
          getManyAndCount: jest.fn().mockResolvedValue([[{ id: 'n1' }], 1]),
        };
        return chain;
      }),
    };
    const venuesSrv = {
      listMineForUser: jest.fn(),
    };
    const module = await Test.createTestingModule({
      providers: [
        NewsService,
        { provide: getRepositoryToken(News), useValue: news },
        { provide: VenuesService, useValue: venuesSrv },
        { provide: PermissionsService, useValue: makePermsMock() },
        { provide: FileStorageService, useValue: { save: jest.fn() } },
      ],
    }).compile();
    const service = module.get(NewsService);
    const res = await service.listMine('u1', 1, 20);
    expect(res.data).toHaveLength(1);
    const calls = chain.where.mock.calls;
    expect(calls[0][0]).toContain('venueId IN (SELECT v.id FROM venues v');
    expect(calls[0][0]).toContain('v."ownerId" = :userId');
    expect(calls[0][1]).toEqual({ userId: 'u1' });
    // Свої заклади читати в пам'ять не потрібно — ідентифікатори в SQL-підзапиті
    expect(venuesSrv.listMineForUser).not.toHaveBeenCalled();
  });
});

describe('NewsService.uploadPhoto — прибирання файлів', () => {
  const file = {
    originalname: 'a.png',
    mimetype: 'image/png',
    size: 10,
    buffer: Buffer.from('x'),
  };
  let service: NewsService;
  let news: any;
  let storage: any;

  beforeEach(async () => {
    news = {
      findOne: jest.fn(),
      save: jest.fn(),
      existsBy: jest.fn().mockResolvedValue(false),
    };
    storage = {
      save: jest.fn().mockResolvedValue({
        url: '/static/news/n1/new.png',
        filename: 'new.png',
        size: 10,
      }),
      remove: jest.fn(),
    };
    const perms = makePermsMock();
    perms.hasPermission.mockResolvedValue(true);
    const module = await Test.createTestingModule({
      providers: [
        NewsService,
        { provide: getRepositoryToken(News), useValue: news },
        { provide: VenuesService, useValue: {} },
        { provide: PermissionsService, useValue: perms },
        { provide: FileStorageService, useValue: storage },
      ],
    }).compile();
    service = module.get(NewsService);
  });

  const withImage = (imageUrl: string | null) =>
    news.findOne.mockResolvedValueOnce({ id: 'n1', venueId: null, imageUrl });

  it.each([
    '/static/news/n1/old.png',
    'https://x.public.blob.vercel-storage.com/news/n1/old.png',
  ])('після заміни видаляє старий файл: %s', async (old) => {
    withImage(old);
    await service.uploadPhoto('n1', 'u1', file);
    expect(storage.remove.mock.calls).toEqual([['news/n1', 'old.png']]);
  });

  it('файл, на який посилається інша новина, не видаляє', async () => {
    withImage('/static/news/n1/old.png');
    news.existsBy.mockResolvedValueOnce(true);
    await service.uploadPhoto('n1', 'u1', file);
    expect(news.existsBy).toHaveBeenCalledWith({
      imageUrl: Like('%/news/n1/old.png'),
    });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it('якщо перевірка посилань впала — завантаження успішне, файл лишається', async () => {
    withImage('/static/news/n1/old.png');
    news.existsBy.mockRejectedValueOnce(new Error('db down'));
    await expect(service.uploadPhoto('n1', 'u1', file)).resolves.toMatchObject({
      filename: 'new.png',
    });
    expect(storage.remove).not.toHaveBeenCalled();
  });

  it.each([null, 'https://example.com/old.png', '/static/news/n2/old.png'])(
    'чуже або відсутнє зображення не чіпає: %s',
    async (old) => {
      withImage(old);
      await service.uploadPhoto('n1', 'u1', file);
      expect(storage.remove).not.toHaveBeenCalled();
    },
  );

  it('якщо запис у БД не вдався — прибирає новий файл, старий лишає', async () => {
    withImage('/static/news/n1/old.png');
    news.save.mockRejectedValueOnce(new Error('db down'));
    await expect(service.uploadPhoto('n1', 'u1', file)).rejects.toThrow(
      'db down',
    );
    expect(storage.remove.mock.calls).toEqual([['news/n1', 'new.png']]);
  });
});
