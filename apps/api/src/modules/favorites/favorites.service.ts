import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Favorite } from './entities/favorite.entity';
import { Venue, VenueStatus } from '../venues/entities/venue.entity';
import { VenuesService } from '../venues/venues.service';
import {
  buildMeta,
  normalizePagination,
} from '../../common/utils/pagination.util';

@Injectable()
export class FavoritesService {
  constructor(
    @InjectRepository(Favorite)
    private readonly favorites: Repository<Favorite>,
    private readonly venuesService: VenuesService,
  ) {}

  async add(userId: string, venueId: string): Promise<void> {
    // Правило «заклад схвалений» — спільна перевірка venues.service.
    await this.venuesService.findByIdApprovedOrThrow(venueId);
    const existing = await this.favorites.findOne({
      where: { userId, venueId },
    });
    if (existing) return;
    await this.favorites.save({ userId, venueId });
  }

  async remove(userId: string, venueId: string): Promise<void> {
    await this.favorites.delete({ userId, venueId });
  }

  async list(userId: string, page = 1, limit = 20) {
    const { offset } = normalizePagination({ page, limit });
    // У списку лише схвалені заклади: видалений (archived) зникає з обраного,
    // а total і сторінки рахуються вже без нього.
    const [favs, total] = await this.favorites
      .createQueryBuilder('f')
      .innerJoin(Venue, 'v', 'v.id = f.venueId AND v.status = :status', {
        status: VenueStatus.Approved,
      })
      .where('f.userId = :userId', { userId })
      .orderBy('f.createdAt', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();
    const venueIds = favs.map((f) => f.venueId);
    // Дані закладу беремо тільки через venues.service — проекція картки
    // зберігає порядок вподобань, неіснуючі заклади відкидаються.
    const data = await this.venuesService.getCardsByIds(venueIds);
    return { data, meta: buildMeta({ page, limit, offset }, total) };
  }
}
