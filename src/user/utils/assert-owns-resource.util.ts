import { ForbiddenException } from '@nestjs/common';
import { User, UserRole } from 'generated/prisma';
import { UserErrorMessages } from '../user.constants';

// Роли с ограничением владения: могут менять только созданные ими ресурсы
const OWNERSHIP_RESTRICTED_ROLES: UserRole[] = [UserRole.MANAGER, UserRole.PARTNER];

export function assertOwnsResource(actor: User, ownerId: number | null | undefined): void {
	if (!OWNERSHIP_RESTRICTED_ROLES.includes(actor.role)) {
		return;
	}
	if (ownerId == null || ownerId !== actor.id) {
		throw new ForbiddenException(UserErrorMessages.FORBIDDEN_BY_OWNERSHIP);
	}
}

// Строгая изоляция приложений: применяется только к роли PARTNER
export function assertPartnerOwnsResource(actor: User, ownerId: number | null | undefined): void {
	if (actor.role !== UserRole.PARTNER) {
		return;
	}
	if (ownerId == null || ownerId !== actor.id) {
		throw new ForbiddenException(UserErrorMessages.FORBIDDEN_BY_OWNERSHIP);
	}
}
