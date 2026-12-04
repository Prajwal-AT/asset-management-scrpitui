import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { MASTER_DATA } from '../schema/master-data';
import { LookupItem, LookupName } from '../schema/types';

export interface ExistingIntegration {
  customerintid: number;
  customerid: number;
  customername: string;
  tenantid: string;
  integrationtype: string;
  applicationid: number;
  customerapplicationsid: number | null;
}

export interface ExistingApplication {
  customerapplicationsid: number;
  customerid: number;
  customername: string;
  tenantid: string;
  integrationtypeid: number;
  applicationid: number;
  isenabled: boolean;
}

export interface CustomerCheckResult {
  integrations: ExistingIntegration[];
  applications: ExistingApplication[];
}

export function errorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as { error?: string } | string | null;
    if (body && typeof body === 'object' && body.error) return body.error;
    return err.status ? `HTTP ${err.status} ${err.statusText}` : 'API server is not reachable';
  }
  return err instanceof Error ? err.message : String(err);
}

/** Master tables are bundled with the app (see masters/ and `npm run masters`); no database round trip. */
@Injectable({ providedIn: 'root' })
export class LookupService {
  private readonly http = inject(HttpClient);

  items(name: LookupName): LookupItem[] {
    return MASTER_DATA[name] ?? [];
  }

  find(name: LookupName, value: string, field = 'id'): LookupItem | undefined {
    if (!value) return undefined;
    return this.items(name).find((item) => String(item[field] ?? '') === value);
  }

  /** Optional duplicate check; the only call that needs the API server. */
  checkCustomer(customerid: string, tenantid: string): Promise<CustomerCheckResult> {
    return firstValueFrom(
      this.http.get<CustomerCheckResult>('/api/customers/check', { params: { customerid, tenantid } }),
    );
  }
}
