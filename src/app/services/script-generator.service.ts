import { Injectable, computed, inject } from '@angular/core';
import { TableKey } from '../schema/types';
import { Issue, generateScript } from './script-generator';
import { WizardStateService } from './wizard-state.service';

@Injectable({ providedIn: 'root' })
export class ScriptGeneratorService {
  private readonly state = inject(WizardStateService);

  readonly result = computed(() => generateScript(this.state.data()));

  readonly issuesByTable = computed(() => {
    const map = new Map<TableKey | 'context', Issue[]>();
    for (const issue of this.result().issues) {
      const key = issue.table ?? 'context';
      map.set(key, [...(map.get(key) ?? []), issue]);
    }
    return map;
  });

  issuesFor(key: TableKey | 'context'): Issue[] {
    return this.issuesByTable().get(key) ?? [];
  }

  fileName(): string {
    const tenant = this.state.data().context.tenantid.trim().replace(/[^\w-]+/g, '_') || 'customer';
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `onboard_${tenant}_${stamp}.sql`;
  }
}
