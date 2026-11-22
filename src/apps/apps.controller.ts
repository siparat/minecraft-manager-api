import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	FileTypeValidator,
	Get,
	Headers,
	HttpCode,
	HttpStatus,
	Logger,
	NotFoundException,
	Param,
	ParseArrayPipe,
	ParseEnumPipe,
	ParseFilePipe,
	ParseFloatPipe,
	ParseIntPipe,
	Patch,
	Post,
	Put,
	Query,
	UploadedFile,
	UploadedFiles,
	UseGuards,
	UseInterceptors,
	UsePipes
} from '@nestjs/common';
import { App, AppAd, AppIssue, AppStatus, IssueStatus, Language, Mod, Prisma, User, UserRole } from 'generated/prisma';
import { ZodValidationPipe } from 'nestjs-zod';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from 'src/auth/guards/optional-jwt-auth.guard';
import { RoleGuard } from 'src/user/guards/role.guard';
import { assertOwnsResource, assertPartnerOwnsResource } from 'src/user/utils/assert-owns-resource.util';
import { CreateAppDto } from './dto/create-app.dto';
import { AppEntity } from './entities/app.entity';
import { AppsService } from './apps.service';
import { LanguageRepository } from './repositories/language.repository';
import { AppsRepository } from './repositories/apps.repository';
import { AppsErrorMessages } from './apps.constants';
import { UpdateAppDto } from './dto/update-app.dto';
import { CreateIssueDto } from './dto/create-issue.dto';
import { AppIssueEntity } from './entities/app-issue.entity';
import { AppIssueRepository } from './repositories/app-issue.repository';
import { AppIssuesCounts } from './interfaces/app-issue.interface';
import { UpdateSdkDto } from './dto/update-sdk.dto';
import { AppSdkEntity } from './entities/app-sdk.entity';
import { AppFullInfo, AppModStatus } from './interfaces/app.interface';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { FileService } from 'src/file/file.service';
import { AndroidBundleValidator } from './validators/android-bundle.validator';
import { ModSearchResponse } from 'src/mod/interfaces/mod-search-response.interface';
import { ModSearchItem } from 'src/mod/interfaces/mod-search-response.interface';
import { ModSortKeys } from 'src/mod/interfaces/mod-sort.interface';
import { ModRepository } from 'src/mod/repositories/mod.repository';
import { ApiBody, ApiHeader, ApiOkResponse, ApiOperation, ApiParam, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserInfo } from 'src/decorators/user-info.decorator';
import { ModCategory } from 'minecraft-manager-schemas';
import { FilterOperation } from 'src/common/types/filter-operations';
import { SetOrderDto } from './dto/set-order.dto';
import { ModEntity } from 'src/mod/entities/mod.entity';
import { RecommendModDto } from './dto/recommend-mod.dto';
import { AppAdDto } from './dto/app-ad.dto';

@Controller('apps')
export class AppsController {
	constructor(
		private appsService: AppsService,
		private languageRepository: LanguageRepository,
		private appsRepository: AppsRepository,
		private appIssueRepository: AppIssueRepository,
		private modRepository: ModRepository,
		private fileService: FileService
	) {}

	// Партнёр может управлять рекламой и настройками только созданных им приложений
	private async assertPartnerOwnsApp(appId: number, user: User): Promise<void> {
		if (user.role !== UserRole.PARTNER) {
			return;
		}
		const app = await this.appsRepository.findById(appId);
		if (!app || app.createdById !== user.id) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
	}

	@Get('languages')
	getAllLanguages(): Promise<Language[]> {
		return this.languageRepository.getAllLanguages();
	}

	@UseGuards(OptionalJwtAuthGuard)
	@Get()
	async getAllApps(@UserInfo() user?: User, @Headers('Language') lanugageCode?: string): Promise<App[]> {
		return this.appsRepository.getAll(lanugageCode, user);
	}

	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Получение информации о приложении' })
	@UseGuards(OptionalJwtAuthGuard)
	@Get(':id')
	async getById(@Param('id', ParseIntPipe) id: number, @UserInfo() user?: User): Promise<AppFullInfo | null> {
		const app = await this.appsRepository.findById(id);
		if (!app || (user?.role === UserRole.PARTNER && app.createdById !== user.id)) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		return app;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@UsePipes(ZodValidationPipe)
	@Post()
	async createApp(@Body() dto: CreateAppDto, @UserInfo() user: User): Promise<AppEntity> {
		const app = await this.appsService.createApp(dto, user.id);
		Logger.log(`[${user.username}] Создано новое приложение ${app.id}`);
		return app;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@UsePipes(ZodValidationPipe)
	@Put(':id')
	async updateApp(
		@Param('id', ParseIntPipe) id: number,
		@Body() dto: UpdateAppDto,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const app = await this.appsService.updateApp(id, dto, user);
		Logger.log(`[${user.username}] Приложение ${app.id} отредактировано`);
		return app;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@Delete(':id')
	async deleteApp(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<void> {
		const app = await this.appsService.deleteApp(appId, user);
		Logger.log(`[${user.username}] Приложение с id ${appId} было удалено`);
		return app;
	}

	@ApiParam({
		name: 'id',
		type: Number,
		description: 'ID приложения',
		required: true
	})
	@ApiBody({
		required: true,
		examples: { 'Создание претензии': { value: { text: 'Текст претензии', email: 'a@b.ru' } } }
	})
	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Создание претензии' })
	@UsePipes(ZodValidationPipe)
	@Post(':id/issue')
	async createIssue(
		@Body() { text, email }: CreateIssueDto,
		@Param('id', ParseIntPipe) id: number
	): Promise<AppIssueEntity> {
		const issue = this.appsService.createIssue(id, email, text);
		Logger.log(`Претензия от пользователя ${email} создана`);
		return issue;
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/issue')
	async searchIssues(
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User,
		@Query('take', new ParseIntPipe({ optional: true })) take: number = 20,
		@Query('skip', new ParseIntPipe({ optional: true })) skip: number = 0,
		@Query('status', new ParseEnumPipe(IssueStatus, { optional: true })) status?: IssueStatus
	): Promise<AppIssue[]> {
		const app = await this.appsRepository.findById(appId);
		if (!app || (user.role === UserRole.PARTNER && app.createdById !== user.id)) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		take = Math.max(0, take);
		skip = Math.max(0, skip);
		return this.appIssueRepository.search(appId, take, skip, status);
	}

	@UseGuards(JwtAuthGuard)
	@Get(':id/issue/counts')
	async getIssueCounts(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppIssuesCounts> {
		const app = await this.appsRepository.findById(appId);
		if (!app || (user.role === UserRole.PARTNER && app.createdById !== user.id)) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}

		return this.appIssueRepository.getCounts(appId);
	}

	@Get(':appId/ads')
	async getAds(@Param('appId', ParseIntPipe) appId: number): Promise<AppAdDto[]> {
		return this.appsService.getAds(appId);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.BUILDER, UserRole.PARTNER]))
	@Get(':appId/ads/export')
	async exportAds(@Param('appId', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppAdDto[]> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.getAds(appId);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.BUILDER, UserRole.PARTNER]))
	@ApiBody({
		schema: {
			example: [
				{ adId: 'inter_main', label: 'Main interstitial', isEnabled: true },
				{ adId: 'native_list', label: 'Native in list', isEnabled: false }
			]
		}
	})
	@Post(':appId/ads/import')
	async importAds(
		@Param('appId', ParseIntPipe) appId: number,
		@Body() ads: AppAd[],
		@UserInfo() user: User
	): Promise<{ count: number }> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.importAds(appId, ads);
	}

	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Получить рекламу приложения по ID' })
	@ApiOkResponse({ schema: { example: { label: 'inter_main', isEnabled: true } } })
	@Get(':appId/ads/:adId')
	async getAd(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('adId') adId: string
	): Promise<Pick<AppAdDto, 'label' | 'isEnabled'>> {
		return this.appsService.getAd(appId, adId);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.BUILDER, UserRole.PARTNER]))
	@ApiBody({
		schema: {
			example: { adId: 'inter_main', label: 'Main interstitial', isEnabled: true }
		}
	})
	@Post(':appId/ads')
	async createAd(
		@Param('appId', ParseIntPipe) appId: number,
		@Body() dto: AppAd,
		@UserInfo() user: User
	): Promise<AppAdDto> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.createAd(appId, dto);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.BUILDER, UserRole.PARTNER]))
	@ApiBody({
		schema: {
			example: { label: 'Main interstitial', isEnabled: false }
		}
	})
	@Put(':appId/ads/:adId')
	async updateAd(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('adId') adId: string,
		@Body() dto: Partial<Pick<AppAdDto, 'label' | 'isEnabled'>>,
		@UserInfo() user: User
	): Promise<AppAdDto> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.updateAd(appId, adId, dto);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.BUILDER, UserRole.PARTNER]))
	@Delete(':appId/ads/:adId')
	async deleteAd(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('adId') adId: string,
		@UserInfo() user: User
	): Promise<void> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.deleteAd(appId, adId);
	}

	@HttpCode(HttpStatus.OK)
	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN]))
	@Post(':id/issue/:issueId/solve')
	async solveAppIssue(
		@Param('id', ParseIntPipe) appId: number,
		@Param('issueId', ParseIntPipe) issueId: number,
		@UserInfo() user: User
	): Promise<AppIssueEntity> {
		const issue = await this.appsService.changeIssueStatus(appId, issueId, IssueStatus.SOLVED);
		Logger.log(`[${user.username}] Претензия с id ${issueId} была решена`);
		return issue;
	}

	@ApiTags('for-builders')
	@ApiBody({
		required: true,
		examples: {
			'Рекомендация мода': {
				value: {
					email: 'a@b.ru',
					description: 'Классный мод'
				}
			}
		}
	})
	@ApiOperation({
		summary: 'Рекомендовать мод',
		description: 'Позволяет рекомендовать мод с отправкой формы в тг'
	})
	@ApiParam({
		name: 'appId',
		type: Number,
		description: 'ID приложения',
		example: 2
	})
	@HttpCode(HttpStatus.OK)
	@UsePipes(ZodValidationPipe)
	@Post(':appId/mod/recommend')
	async recommendMod(@Param('appId', ParseIntPipe) appId: number, @Body() dto: RecommendModDto): Promise<void> {
		await this.appsService.recommendMod(appId, dto);
	}

	@Get(':appId/mod/random')
	async getRandomMod(@Param('appId', ParseIntPipe) appId: number): Promise<Mod> {
		const mod = await this.appsRepository.getRandomModFromApp(appId);
		if (!mod) {
			throw new NotFoundException(AppsErrorMessages.APP_DOES_NOT_CONTAIN_MODS);
		}
		return mod;
	}

	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Получить мод дня' })
	@ApiParam({ name: 'appId', type: Number, description: 'ID приложения' })
	@ApiHeader({ name: 'Language', required: false, description: 'Код языка' })
	@ApiOkResponse({ schema: { example: { id: 1, title: 'Mod of day' } } })
	@Get(':appId/mod/day')
	async getModOfDay(
		@Param('appId', ParseIntPipe) appId: number,
		@Headers('Language') language?: string
	): Promise<ModSearchItem> {
		return this.appsService.getModOfDay(appId, language);
	}

	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Получить новинки приложения' })
	@ApiParam({ name: 'appId', type: Number, description: 'ID приложения' })
	@ApiQuery({ name: 'take', type: Number, required: false, description: 'Сколько модов вернуть, по умолчанию 10' })
	@ApiHeader({ name: 'Language', required: false, description: 'Код языка' })
	@ApiOkResponse({ schema: { example: { count: 1, mods: [{ id: 1, title: 'New mod' }] } } })
	@Get(':appId/mod/new')
	async getNewMods(
		@Param('appId', ParseIntPipe) appId: number,
		@Query('take', new ParseIntPipe({ optional: true })) take: number = 10,
		@Headers('Language') language?: string
	): Promise<ModSearchResponse> {
		return this.appsService.getNewMods(appId, Math.max(0, take), language);
	}

	@ApiTags('for-builders')
	@ApiOperation({
		summary: 'Поиск модов у приложения',
		description: 'Позволяет искать моды у конкретного приложения с фильтрацией, сортировкой и пагинацией.'
	})
	@ApiParam({
		name: 'appId',
		type: Number,
		description: 'ID приложения',
		example: 42
	})
	@ApiParam({
		name: 'status',
		enum: AppModStatus,
		description: 'Статус мода'
	})
	@ApiQuery({
		name: 'take',
		type: Number,
		required: false,
		description: 'Сколько элементов вернуть (по умолчанию 10)',
		example: 10
	})
	@ApiQuery({
		name: 'skip',
		type: Number,
		required: false,
		description: 'Сколько элементов пропустить (по умолчанию 0)',
		example: 0
	})
	@ApiQuery({
		name: 'q',
		type: String,
		required: false,
		description: 'Поисковая строка'
	})
	@ApiQuery({
		name: 'sort_key',
		enum: ModSortKeys,
		required: false,
		description: 'Поле для сортировки'
	})
	@ApiQuery({
		name: 'sort_value',
		enum: Prisma.SortOrder,
		required: false,
		description: 'Порядок сортировки (asc или desc)'
	})
	@ApiQuery({
		name: 'versions',
		type: String,
		required: false,
		description: 'Фильтр по версиям, несколько через `+`'
	})
	@ApiQuery({ name: 'category', enum: ModCategory, required: false })
	@ApiQuery({
		name: 'rating',
		type: Number,
		required: false,
		description: 'Выборка по рейтингу',
		example: 4.5
	})
	@ApiQuery({
		name: 'ratingOperator',
		enum: FilterOperation,
		required: false,
		description: 'EQUALS - равен; LT - меньше; LTE - меньше или равен; GT - больше; GTE - больше или равен; '
	})
	@ApiQuery({
		name: 'commentsCount',
		type: Number,
		required: false,
		description: 'Выборка по количествам комментариев',
		example: 10
	})
	@ApiQuery({
		name: 'commentsCountOperator',
		enum: FilterOperation,
		required: false,
		description: 'EQUALS - равен; LT - меньше; LTE - меньше или равен; GT - больше; GTE - больше или равен; '
	})
	@ApiHeader({
		name: 'Language',
		required: false,
		description: 'Код языка'
	})
	@ApiOkResponse({ schema: { example: { count: 1, mods: [{ id: 1, title: 'Mod', trendingPosition: 3 }] } } })
	@Get(':appId/mod/:status')
	async searchModsFromApp(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('status', new ParseEnumPipe(AppModStatus)) status: (typeof AppModStatus)[number],
		@Query('take', new ParseIntPipe({ optional: true })) take: number = 10,
		@Query('skip', new ParseIntPipe({ optional: true })) skip: number = 0,
		@Query('q') q?: string,
		@Query('sort_key', new ParseEnumPipe(ModSortKeys, { optional: true })) sortKey?: (typeof ModSortKeys)[number],
		@Query('sort_value', new ParseEnumPipe(Prisma.SortOrder, { optional: true })) sortValue?: Prisma.SortOrder,
		@Query('versions', new ParseArrayPipe({ optional: true, separator: '+' })) versions?: string[],
		@Query('category', new ParseEnumPipe(ModCategory, { optional: true })) category?: ModCategory,
		@Query('rating', new ParseFloatPipe({ optional: true })) rating?: number,
		@Query('commentsCount', new ParseIntPipe({ optional: true })) commentsCount?: number,
		@Query('ratingOperator', new ParseEnumPipe(FilterOperation, { optional: true })) ratingOperator?: FilterOperation,
		@Query('commentsCountOperator', new ParseEnumPipe(FilterOperation, { optional: true }))
		commentsCountOperator?: FilterOperation,
		@Headers('Language') language?: string
	): Promise<ModSearchResponse> {
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		const searchIsActived = status == 'actived';
		const sort = sortKey && sortValue ? { key: sortKey, value: sortValue } : undefined;
		take = Math.max(0, take);
		skip = Math.max(0, skip);
		const ratingFilter = rating && ratingOperator ? { operator: ratingOperator, value: rating } : undefined;
		const commentsCountFilter =
			commentsCount && commentsCountOperator ? { operator: commentsCountOperator, value: commentsCount } : undefined;
		if (language !== 'ru') {
			language = 'en';
		}
		const appMods = await this.modRepository.searchModsFromApp(
			appId,
			searchIsActived,
			take,
			skip,
			language,
			q,
			versions,
			category,
			ratingFilter,
			commentsCountFilter,
			sort
		);

		appMods.mods = appMods.mods.map((m) => {
			const description = (m as ModEntity).translations[0]?.description;
			if (language && description) {
				m.description = description;
			}
			(m as ModEntity).translations = [];
			return m;
		});
		return appMods;
	}

	@HttpCode(HttpStatus.OK)
	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER]))
	@UsePipes(ZodValidationPipe)
	@Post('order/set')
	async setOrder(@Body() { order }: SetOrderDto): Promise<void> {
		await this.appsRepository.setOrder(order);
	}

	@HttpCode(HttpStatus.OK)
	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@UsePipes(ZodValidationPipe)
	@Post(':appId/mod/order/set')
	async setModsOrder(
		@Body() { order }: SetOrderDto,
		@Param('appId', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<void> {
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		assertPartnerOwnsResource(user, app.createdById);
		await this.appsRepository.setModsOrder(appId, order);
	}

	@HttpCode(HttpStatus.OK)
	@ApiTags('for-builders')
	@ApiOperation({ summary: 'Зафиксировать установку мода из приложения' })
	@ApiParam({ name: 'appId', type: Number, description: 'ID приложения' })
	@ApiParam({ name: 'modId', type: Number, description: 'ID мода' })
	@ApiOkResponse({ schema: { example: { downloadsCount: 42 } } })
	@Post(':appId/mod/:modId/download')
	async incrementModDownloads(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('modId', ParseIntPipe) modId: number
	): Promise<{ downloadsCount: number }> {
		return this.appsService.incrementModDownloads(appId, modId);
	}

	@HttpCode(HttpStatus.OK)
	@UseGuards(JwtAuthGuard)
	@Post(':appId/mod/:modId/toggle')
	async toggleMod(
		@Param('appId', ParseIntPipe) appId: number,
		@Param('modId', ParseIntPipe) modId: number,
		@UserInfo() user: User
	): Promise<AppEntity> {
		return this.appsService.toggleModFromApp(appId, modId, user);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN]))
	@Post(':id/issue/:issueId/delete')
	async deleteAppIssue(
		@Param('id', ParseIntPipe) appId: number,
		@Param('issueId', ParseIntPipe) issueId: number,
		@UserInfo() user: User
	): Promise<AppIssueEntity> {
		const issue = await this.appsService.changeIssueStatus(appId, issueId, IssueStatus.DELETED);
		Logger.log(`[${user.username}] Претензия с id ${issueId} была удалена`);
		return issue;
	}

	@UsePipes(ZodValidationPipe)
	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.PARTNER]))
	@Put(':id/sdk')
	async updateSdk(
		@Body() dto: UpdateSdkDto,
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<AppSdkEntity> {
		await this.assertPartnerOwnsApp(appId, user);
		return this.appsService.updateSdk(appId, dto);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.PARTNER]))
	@Post(':id/sdk/ads/toggle')
	async toggleViewAds(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppSdkEntity> {
		await this.assertPartnerOwnsApp(appId, user);
		const sdk = await this.appsService.toggleViewAds(appId);
		Logger.log(`[${user.username}] Реклама приложения ${appId} была переключена`);
		return sdk;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.PARTNER]))
	@Post(':id/sdk/ads/open/toggle')
	async toggleViewOpenAds(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppSdkEntity> {
		await this.assertPartnerOwnsApp(appId, user);
		const sdk = await this.appsService.toggleViewAds(appId, 'open');
		Logger.log(`[${user.username}] Open реклама приложения ${appId} была переключена`);
		return sdk;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.PARTNER]))
	@Post(':id/sdk/ads/inter/toggle')
	async toggleViewInterAds(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppSdkEntity> {
		await this.assertPartnerOwnsApp(appId, user);
		const sdk = await this.appsService.toggleViewAds(appId, 'inter');
		Logger.log(`[${user.username}] Inter реклама приложения ${appId} была переключена`);
		return sdk;
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.PARTNER]))
	@Post(':id/sdk/ads/native/toggle')
	async toggleViewNativeAds(@Param('id', ParseIntPipe) appId: number, @UserInfo() user: User): Promise<AppSdkEntity> {
		await this.assertPartnerOwnsApp(appId, user);
		const sdk = await this.appsService.toggleViewAds(appId, 'native');
		Logger.log(`[${user.username}] Native реклама приложения ${appId} была переключена`);
		return sdk;
	}

	@UseGuards(JwtAuthGuard)
	@Patch(':id/status/:status')
	async setNewStatus(
		@Param('id', ParseIntPipe) appId: number,
		@Param('status', new ParseEnumPipe(AppStatus)) status: AppStatus,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const app = await this.appsService.setNewStatus(appId, status, user);
		Logger.log(`[${user.username}] Статус приложения ${app.id} обновлён`);
		return app;
	}

	@UseInterceptors(FileInterceptor('apk', { limits: { fileSize: 157286400 } }))
	@UseGuards(JwtAuthGuard)
	@Post(':id/apk')
	async uploadApk(
		@UploadedFile(
			new ParseFilePipe({
				validators: [new FileTypeValidator({ fileType: 'application/vnd.android.package-archive' })]
			})
		)
		file: Express.Multer.File,
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		assertOwnsResource(user, app.createdById);
		const uploadedFile = await this.fileService.saveFile(file);
		if (app.apk) {
			const filename = app.apk.split('/').pop();
			filename && (await this.fileService.deleteFile(filename));
		}
		const appEntity = new AppEntity({ ...app, apk: uploadedFile.url });
		await this.appsRepository.update(appId, appEntity);
		Logger.log(`[${user.username}] Загружен apk ${uploadedFile.filename} приложению ${app.id}`);
		return appEntity;
	}

	@UseInterceptors(FileInterceptor('firebase', { limits: { fileSize: 1048576 } }))
	@UseGuards(JwtAuthGuard)
	@Post(':id/firebase')
	async uploadFirebase(
		@UploadedFile()
		file: Express.Multer.File,
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		assertOwnsResource(user, app.createdById);
		const uploadedFile = await this.fileService.saveFile(file);
		if (app.firebaseFile) {
			const filename = app.firebaseFile.split('/').pop();
			filename && (await this.fileService.deleteFile(filename));
		}
		const appEntity = new AppEntity({ ...app, firebaseFile: uploadedFile.url });
		await this.appsRepository.update(appId, appEntity);
		Logger.log(`[${user.username}] Загружен firebaseID ${uploadedFile.filename} приложению ${app.id}`);
		return appEntity;
	}

	@UseInterceptors(FileInterceptor('bundle', { limits: { fileSize: 157286400 } }))
	@UseGuards(JwtAuthGuard)
	@Post(':id/bundle')
	async uploadBundle(
		@UploadedFile(
			new ParseFilePipe({
				validators: [new AndroidBundleValidator()]
			})
		)
		file: Express.Multer.File,
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}
		assertOwnsResource(user, app.createdById);
		const uploadedFile = await this.fileService.saveFile(file);
		if (app.bundle) {
			const filename = app.bundle.split('/').pop();
			filename && (await this.fileService.deleteFile(filename));
		}
		const appEntity = new AppEntity({ ...app, bundle: uploadedFile.url });
		await this.appsRepository.update(appId, appEntity);
		Logger.log(`[${user.username}] Загружен bundle ${uploadedFile.filename} приложению ${app.id}`);
		return appEntity;
	}

	@UseInterceptors(FilesInterceptor('screenshot', undefined, { limits: { fileSize: 5242880 } }))
	@UseGuards(JwtAuthGuard)
	@Post(':id/screenshots')
	async uploadScreenshots(
		@UploadedFiles()
		files: Express.Multer.File[],
		@Param('id', ParseIntPipe) appId: number,
		@UserInfo() user: User
	): Promise<AppEntity> {
		const filesIncludesOnlyImage = !files.some((f) => !f.mimetype.includes('image'));
		if (!filesIncludesOnlyImage) {
			throw new BadRequestException('Некоторые файлы не прошли проверку');
		}
		const app = await this.appsRepository.findById(appId);
		if (!app) {
			throw new NotFoundException(AppsErrorMessages.NOT_FOUND);
		}

		assertOwnsResource(user, app.createdById);
		const result: string[] = [];

		for (const file of files) {
			const uploadedFile = await this.fileService.uploadImage(file);
			result.push(uploadedFile.url);
		}

		const appEntity = new AppEntity(app).setScreenshots(result);
		await this.appsRepository.update(appId, appEntity);

		for (const url of app.appScreenshots) {
			const filename = url.split('/').pop()!;

			await this.fileService.deleteFile(filename);
		}

		Logger.log(`[${user.username}] Загружено ${result.length} скриншотов приложению ${app.id}`);

		return appEntity;
	}
}
