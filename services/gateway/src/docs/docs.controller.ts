import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Public } from '@arcedia/service-kit';
import { CONFIG, SERVICES, type GatewayConfig, type ServiceName } from '../config.js';
import { ServiceRegistry, UpstreamError } from '../resilience/registry.js';

/** Each service's OpenAPI document, rewritten so "Try it out" goes through the gateway. */
@ApiExcludeController()
@Controller('api/docs')
export class DocsController {
  constructor(
    private readonly registry: ServiceRegistry,
    @Inject(CONFIG) private readonly config: GatewayConfig,
  ) {}

  @Public()
  @Get(':service/openapi.json')
  async document(@Param('service') service: string) {
    if (!this.config.docs || !SERVICES.includes(service as ServiceName))
      throw new NotFoundException();
    let doc: { paths: Record<string, unknown> };
    try {
      doc = await this.registry.getJson<{ paths: Record<string, unknown> }>(
        service as ServiceName,
        '/openapi.json',
        { timeoutMs: 10_000 },
      );
    } catch (error) {
      if (error instanceof UpstreamError) {
        throw new ServiceUnavailableException(`The ${service} API docs are unavailable`);
      }
      throw error;
    }
    const paths = Object.fromEntries(
      Object.entries(doc.paths).filter(([p]) => p !== '/health' && !p.includes('/internal')),
    );
    return { ...doc, servers: [{ url: '/api' }], paths };
  }
}
