#!/usr/bin/env node
// Packages wordpress-plugin/siteforge-connector into public/downloads/siteforge-connector.zip
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import JSZip from 'jszip';
const src = 'wordpress-plugin/siteforge-connector';
const zip = new JSZip();
for (const f of readdirSync(src)) zip.file(`siteforge-connector/${f}`, readFileSync(join(src, f)));
mkdirSync('public/downloads', { recursive: true });
writeFileSync('public/downloads/siteforge-connector.zip', await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', date: new Date('2026-12-01T00:00:00Z') }));
console.log('wrote public/downloads/siteforge-connector.zip');
