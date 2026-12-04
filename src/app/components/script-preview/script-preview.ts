import { Component, computed, inject, input, signal } from '@angular/core';
import { ScriptGeneratorService } from '../../services/script-generator.service';

@Component({
  selector: 'app-script-preview',
  templateUrl: './script-preview.html',
  styleUrl: './script-preview.css',
})
export class ScriptPreview {
  readonly title = input('Generated script');

  private readonly generator = inject(ScriptGeneratorService);

  readonly result = this.generator.result;
  readonly issueCount = computed(() => this.result().issues.length);
  readonly lineCount = computed(() => this.result().sql.split('\n').length);
  readonly copied = signal(false);

  async copy(): Promise<void> {
    const sql = this.result().sql;
    try {
      await navigator.clipboard.writeText(sql);
    } catch {
      const area = document.createElement('textarea');
      area.value = sql;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  download(): void {
    const blob = new Blob([this.result().sql], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = this.generator.fileName();
    link.click();
    URL.revokeObjectURL(url);
  }
}
