import { Body, Controller, Delete, Get, Param, Post, Put, Res, UseGuards, UsePipes } from '@nestjs/common';
import { PolicyEntity } from './entities/policy.entity';
import { ZodValidationPipe } from 'nestjs-zod';
import { JwtAuthGuard } from 'src/auth/guards/jwt-auth.guard';
import { RoleGuard } from 'src/user/guards/role.guard';
import { assertOwnsResource } from 'src/user/utils/assert-owns-resource.util';
import { User, UserRole } from 'generated/prisma';
import { UserInfo } from 'src/decorators/user-info.decorator';
import { CreatePolicyDto } from './dto/create-policy.dto';
import { PolicyService } from './policy.service';
import { BadPolicySlugException } from './exceptions/bad-policy-slug.exception';
import { PolicyRepository } from './repositories/policy.repository';
import { PolicyNotFoundException } from './exceptions/policy-not-found.exception';
import { UpdatePolicyDto } from './dto/update-policy.dto';
import { Response } from 'express';
import { getContentTypeForPolicy } from './utils/get-content-type-for-policy.utils';

@Controller('policy')
export class PolicyController {
	constructor(
		private policyService: PolicyService,
		private policyRepository: PolicyRepository
	) {}

	@UseGuards(JwtAuthGuard)
	@Get()
	async getAllPolicies(): Promise<PolicyEntity[]> {
		const allPolicies = await this.policyRepository.getAllPolicies();
		return allPolicies.map((p) => PolicyEntity.createFromModel({ ...p, content: '' }));
	}

	@Get(':slug')
	async getBySlug(@Param('slug') slug?: string): Promise<PolicyEntity> {
		if (!slug) {
			throw new BadPolicySlugException();
		}
		const policy = await this.policyRepository.findBySlug(slug);
		if (!policy) {
			throw new PolicyNotFoundException(slug);
		}
		return PolicyEntity.createFromModel(policy);
	}

	@Get('content/:slug')
	async getContentBySlug(@Res() res: Response, @Param('slug') slug?: string): Promise<void> {
		if (!slug) {
			throw new BadPolicySlugException();
		}
		const policy = await this.policyRepository.findBySlug(slug);
		if (!policy) {
			throw new PolicyNotFoundException(slug);
		}
		const contentType = getContentTypeForPolicy(slug);
		res.setHeader('Content-Type', contentType);
		res.send(policy.content);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@UsePipes(ZodValidationPipe)
	@Post()
	async create(@Body() dto: CreatePolicyDto, @UserInfo() user: User): Promise<PolicyEntity> {
		return this.policyService.createPolicy(dto, user.id);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@UsePipes(ZodValidationPipe)
	@Put(':slug')
	async update(
		@Body() dto: UpdatePolicyDto,
		@Param('slug') slug: string | undefined,
		@UserInfo() user: User
	): Promise<PolicyEntity> {
		if (!slug) {
			throw new BadPolicySlugException();
		}
		return this.policyService.updatePolicy(slug, dto, user);
	}

	@UseGuards(JwtAuthGuard, new RoleGuard([UserRole.ADMIN, UserRole.MANAGER, UserRole.PARTNER]))
	@Delete(':slug')
	async delete(@Param('slug') slug: string | undefined, @UserInfo() user: User): Promise<void> {
		if (!slug) {
			throw new BadPolicySlugException();
		}
		const existedPolicy = await this.policyRepository.findBySlug(slug);
		if (!existedPolicy) {
			throw new PolicyNotFoundException(slug);
		}
		assertOwnsResource(user, existedPolicy.createdById);
		return this.policyRepository.delete(slug);
	}
}
