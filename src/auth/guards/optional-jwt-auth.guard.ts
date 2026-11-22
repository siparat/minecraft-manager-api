import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

// Гвард для публичных эндпоинтов: если токен валиден — кладёт пользователя в request.user,
// если токена нет или он невалидный — пропускает запрос как анонимный (без ошибки)
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
	override handleRequest<TUser>(_err: unknown, user: TUser): TUser | undefined {
		return user || undefined;
	}
}
