/**
 * Axiom Quant AI - PostgreSQL Operational Schema (Drizzle ORM)
 * Core operational tables for users/RBAC, strategy registry, research experiments,
 * background job registry, portfolio allocations, idempotent order requests,
 * immutable audit events, and system configuration.
 */

import {
  pgTable,
  serial,
  text,
  integer,
  doublePrecision,
  boolean,
  timestamp,
  jsonb,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  role: text('role').notNull().default('RESEARCH'), // RESEARCH | OPERATOR
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const strategyRegistry = pgTable('strategy_registry', {
  id: serial('id').primaryKey(),
  strategyKey: text('strategy_key').notNull().unique(),
  name: text('name').notNull(),
  family: text('family').notNull(),
  version: text('version').notNull().default('1.0.0'),
  status: text('status').notNull().default('RESEARCH'), // RESEARCH | QUALIFIED | REJECTED | DEMO
  parametersJson: jsonb('parameters_json').notNull(),
  createdByUid: text('created_by_uid').references(() => users.uid),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const researchExperiments = pgTable('research_experiments', {
  id: serial('id').primaryKey(),
  experimentCode: text('experiment_code').notNull().unique(),
  symbol: text('symbol').notNull(),
  experimentType: text('experiment_type').notNull(), // EXP_A..E | HYPOTHESIS
  netReturnPct: doublePrecision('net_return_pct').notNull(),
  profitFactor: doublePrecision('profit_factor').notNull(),
  sharpeRatio: doublePrecision('sharpe_ratio').notNull(),
  maxDrawdownPct: doublePrecision('max_drawdown_pct').notNull(),
  cvar95Pct: doublePrecision('cvar_95_pct').notNull(),
  metricsJson: jsonb('metrics_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const jobRegistry = pgTable('job_registry', {
  id: serial('id').primaryKey(),
  jobId: text('job_id').notNull().unique(),
  jobType: text('job_type').notNull(),
  status: text('status').notNull().default('QUEUED'), // QUEUED | RUNNING | COMPLETED | FAILED | CANCELLED
  progressPct: integer('progress_pct').notNull().default(0),
  retryCount: integer('retry_count').notNull().default(0),
  inputParams: jsonb('input_params').notNull(),
  resultLocation: text('result_location'),
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
});

export const portfolioAllocations = pgTable('portfolio_allocations', {
  id: serial('id').primaryKey(),
  snapshotId: text('snapshot_id').notNull(),
  strategyKey: text('strategy_key').notNull(),
  weightPct: doublePrecision('weight_pct').notNull(),
  riskContributionPct: doublePrecision('risk_contribution_pct').notNull(),
  regime: text('regime').notNull(),
  ledoitWolfDelta: doublePrecision('ledoit_wolf_delta').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const orderRequests = pgTable('order_requests', {
  id: serial('id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  environment: text('environment').notNull().default('DEMO'), // PAPER | DEMO (LIVE locked)
  symbol: text('symbol').notNull(),
  side: text('side').notNull(), // BUY | SELL
  quantity: doublePrecision('quantity').notNull(),
  riskApproved: boolean('risk_approved').notNull().default(false),
  status: text('status').notNull().default('PENDING_RISK'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditEvents = pgTable('audit_events', {
  id: serial('id').primaryKey(),
  eventId: text('event_id').notNull().unique(),
  severity: text('severity').notNull(), // INFO | WARN | CRITICAL
  eventType: text('event_type').notNull(),
  actor: text('actor').notNull(),
  route: text('route').notNull(),
  detail: text('detail').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const systemConfiguration = pgTable('system_configuration', {
  id: serial('id').primaryKey(),
  configKey: text('config_key').notNull().unique(),
  configValue: jsonb('config_value').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Stage 2A: Academic Research Intelligence Tables
export const academicPapers = pgTable('academic_papers', {
  id: serial('id').primaryKey(),
  paperKey: text('paper_key').notNull().unique(), // e.g. arxiv:2301.00001 | doi:10.2139/ssrn.xxx | openalex:Wxxx
  source: text('source').notNull(), // ARXIV | SSRN | CROSSREF | OPENALEX
  externalId: text('external_id').notNull(),
  title: text('title').notNull(),
  authorsJson: jsonb('authors_json').notNull(), // string[]
  publicationDate: text('publication_date'),
  abstract: text('abstract'),
  sourceUrl: text('source_url').notNull(),
  pdfUrl: text('pdf_url'),
  accessLevel: text('access_level').notNull().default('ABSTRACT_ONLY'), // FULL_TEXT | ABSTRACT_ONLY | METADATA_ONLY
  metadataJson: jsonb('metadata_json').notNull(), // venue, citationCount, references, doi, license
  retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
});

export const academicPaperAnalyses = pgTable('academic_paper_analyses', {
  id: serial('id').primaryKey(),
  paperKey: text('paper_key').notNull().references(() => academicPapers.paperKey),
  analysisVersion: text('analysis_version').notNull().default('2A.1'),
  accessScope: text('access_scope').notNull().default('ABSTRACT_METADATA_ONLY'), // FULL_TEXT | ABSTRACT_METADATA_ONLY
  extractedFactsJson: jsonb('extracted_facts_json').notNull(),
  axiomInterpretationJson: jsonb('axiom_interpretation_json').notNull(),
  modelUsed: text('model_used').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const researchProposals = pgTable('research_proposals', {
  id: serial('id').primaryKey(),
  proposalCode: text('proposal_code').notNull().unique(),
  paperKey: text('paper_key').notNull().references(() => academicPapers.paperKey),
  exactCitation: text('exact_citation').notNull(),
  sourceUrl: text('source_url').notNull(),
  title: text('title').notNull(),
  originalFormulation: text('original_formulation'),
  interpretedFormulation: text('interpreted_formulation').notNull(),
  requiredDatasetsJson: jsonb('required_datasets_json').notNull(),
  assumptionsJson: jsonb('assumptions_json').notNull(),
  proposedTestsJson: jsonb('proposed_tests_json').notNull(),
  confoundingFactorsJson: jsonb('confounding_factors_json').notNull(),
  expectedLimitationsJson: jsonb('expected_limitations_json').notNull(),
  status: text('status').notNull().default('PROPOSAL'), // PROPOSAL | ARCHIVED (never auto-promoted)
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Dukascopy Historical Tick Infrastructure (Timestamp, Bid, Ask, Bid Volume, Ask Volume)
export const dukascopyTicks = pgTable('dukascopy_ticks', {
  id: serial('id').primaryKey(),
  tickKey: text('tick_key').notNull().unique(), // e.g. EURUSD|1707141600123|0
  symbol: text('symbol').notNull(),
  timestamp: timestamp('timestamp', { withTimezone: true }).notNull(),
  bid: doublePrecision('bid').notNull(),
  ask: doublePrecision('ask').notNull(),
  bidVolume: doublePrecision('bid_volume').notNull(),
  askVolume: doublePrecision('ask_volume').notNull(),
  spreadBps: doublePrecision('spread_bps').notNull(),
  hourBucket: text('hour_bucket').notNull(), // YYYY-MM-DDTHH
  ingestMethod: text('ingest_method').notNull().default('DUKASCOPY_HTTP_BI5'),
  ingestedAt: timestamp('ingested_at').defaultNow().notNull(),
});

// NEON Dukascopy Data Acquisition Engine — Durable Job Queue & Batch Metadata
// (Raw tick CSV/ZIP files are stored on disk under data/neon_dukascopy/, never bulk-inserted into PG)
export const neonDukascopyJobs = pgTable('neon_dukascopy_jobs', {
  id: serial('id').primaryKey(),
  jobId: text('job_id').notNull().unique(),
  dedupeKey: text('dedupe_key').notNull(),
  provider: text('provider').notNull().default('DUKASCOPY'),
  instrument: text('instrument').notNull(),
  dataMode: text('data_mode').notNull(), // TICK_VOLUME | TICK_PRICE_ONLY | OHLC
  rangeMode: text('range_mode').notNull(), // CUSTOM | MONTHLY | YEARLY
  ohlcInterval: text('ohlc_interval').notNull().default('1MIN'), // 1MIN | 1HOUR | 1DAY
  startUtc: text('start_utc').notNull(), // inclusive UTC ISO
  endUtc: text('end_utc').notNull(), // exclusive UTC ISO
  skipExistingVerified: boolean('skip_existing_verified').notNull().default(true),
  status: text('status').notNull().default('PENDING'), // PENDING | RUNNING | COMPLETED | FAILED | CANCEL_REQUESTED | CANCELLED
  totalBatches: integer('total_batches').notNull().default(0),
  completedBatches: integer('completed_batches').notNull().default(0),
  failedBatches: integer('failed_batches').notNull().default(0),
  skippedBatches: integer('skipped_batches').notNull().default(0),
  progressPct: integer('progress_pct').notNull().default(0),
  totalRecords: integer('total_records').notNull().default(0),
  manifestPath: text('manifest_path'),
  archiveZipPath: text('archive_zip_path'),
  auditSummaryJson: jsonb('audit_summary_json'),
  errorMessage: text('error_message'),
  createdBy: text('created_by').notNull().default('researcher'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  startedAt: timestamp('started_at'),
  completedAt: timestamp('completed_at'),
});

export const neonDukascopyBatches = pgTable('neon_dukascopy_batches', {
  id: serial('id').primaryKey(),
  batchId: text('batch_id').notNull().unique(),
  jobId: text('job_id').notNull().references(() => neonDukascopyJobs.jobId),
  provider: text('provider').notNull().default('DUKASCOPY'),
  instrument: text('instrument').notNull(),
  dataMode: text('data_mode').notNull(),
  batchKey: text('batch_key').notNull(), // deterministic identity for duplicate skip & verification
  monthLabel: text('month_label').notNull(), // YYYY-MM
  batchStartUtc: text('batch_start_utc').notNull(), // inclusive UTC ISO
  batchEndUtc: text('batch_end_utc').notNull(), // exclusive UTC ISO
  status: text('status').notNull().default('PENDING'), // PENDING | RUNNING | COMPLETED | FAILED | SKIPPED | CANCELLED
  attemptCount: integer('attempt_count').notNull().default(0),
  recordsCount: integer('records_count').notNull().default(0),
  csvPath: text('csv_path'),
  zipPath: text('zip_path'),
  auditReportPath: text('audit_report_path'),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  checksumSha256: text('checksum_sha256'),
  volumeAvailable: boolean('volume_available').notNull().default(false),
  volumeUnits: text('volume_units').notNull().default('UNAVAILABLE'),
  validationStatus: text('validation_status').notNull().default('UNAUDITED'), // UNAUDITED | VERIFIED | REJECTED
  auditReportJson: jsonb('audit_report_json'),
  errorMessage: text('error_message'),
  downloadedAt: timestamp('downloaded_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const neonDatasetRegistry = pgTable('neon_dataset_registry', {
  id: serial('id').primaryKey(),
  datasetKey: text('dataset_key').notNull().unique(),
  jobId: text('job_id').notNull(),
  provider: text('provider').notNull().default('DUKASCOPY'),
  instrument: text('instrument').notNull(),
  dataMode: text('data_mode').notNull(),
  ohlcInterval: text('ohlc_interval').notNull().default('TICK'),
  startUtc: text('start_utc').notNull(),
  endUtc: text('end_utc').notNull(),
  recordsCount: integer('records_count').notNull().default(0),
  barsCount: integer('bars_count').notNull().default(0),
  volumeAvailable: boolean('volume_available').notNull().default(false),
  volumeUnits: text('volume_units').notNull().default('UNAVAILABLE'),
  validationStatus: text('validation_status').notNull().default('UNAUDITED'), // UNAUDITED | VERIFIED | REJECTED
  csvPath: text('csv_path').notNull(),
  zipPath: text('zip_path'),
  auditReportPath: text('audit_report_path').notNull(),
  manifestPath: text('manifest_path'),
  fileSizeBytes: integer('file_size_bytes').notNull().default(0),
  checksumSha256: text('checksum_sha256').notNull(),
  auditSummaryJson: jsonb('audit_summary_json').notNull(),
  downloadTimestamp: timestamp('download_timestamp').defaultNow().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Live Quant Intelligence & Risk Engine — Research Signal Audit Trail & Governance Tables
export const liveSignalAuditLog = pgTable('live_signal_audit_log', {
  id: serial('id').primaryKey(),
  signalId: text('signal_id').notNull().unique(),
  signalTimestamp: timestamp('signal_timestamp', { withTimezone: true }).notNull(),
  instrument: text('instrument').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  marketType: text('market_type').notNull(), // SPOT | FUTURES
  dataSource: text('data_source').notNull(),
  horizon: text('horizon').notNull(), // SCALP | INTRADAY | SWING
  observationCount: integer('observation_count').notNull().default(0),
  referencePrice: doublePrecision('reference_price').notNull(),
  spreadBps: doublePrecision('spread_bps'),
  volatilityPct: doublePrecision('volatility_pct'),
  volatilityRegime: text('volatility_regime').notNull().default('UNKNOWN'),
  classification: text('classification').notNull(), // BUY | HOLD | SELL
  compositeScore: doublePrecision('composite_score').notNull(),
  signalStrength: doublePrecision('signal_strength').notNull(), // 0..100 (NOT probability of profit)
  forcedHoldReason: text('forced_hold_reason'),
  componentsJson: jsonb('components_json').notNull(),
  weightsJson: jsonb('weights_json').notNull(),
  thresholdsJson: jsonb('thresholds_json').notNull(),
  indicatorValuesJson: jsonb('indicator_values_json').notNull(),
  riskParamsJson: jsonb('risk_params_json'),
  reasonsJson: jsonb('reasons_json').notNull(),
  ruleVersion: text('rule_version').notNull().default('LQI-1.0.0'),
  recordedBy: text('recorded_by').notNull().default('researcher'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liveRiskAssessments = pgTable('live_risk_assessments', {
  id: serial('id').primaryKey(),
  assessmentId: text('assessment_id').notNull().unique(),
  instrument: text('instrument').notNull(),
  exchange: text('exchange').notNull().default('BINANCE'),
  marketType: text('market_type').notNull(), // SPOT | FUTURES
  horizon: text('horizon').notNull(), // SCALP | INTRADAY | SWING
  accountCapital: doublePrecision('account_capital').notNull(),
  accountCurrency: text('account_currency').notNull().default('USDT'),
  riskPct: doublePrecision('risk_pct').notNull(),
  maxLeverage: doublePrecision('max_leverage').notNull(),
  actualLeverage: doublePrecision('actual_leverage').notNull(),
  entryPrice: doublePrecision('entry_price').notNull(),
  stopPrice: doublePrecision('stop_price').notNull(),
  targetPrice: doublePrecision('target_price'),
  finalQuantity: doublePrecision('final_quantity').notNull(),
  notional: doublePrecision('notional').notNull(),
  requiredMargin: doublePrecision('required_margin').notNull(),
  effectiveLeverage: doublePrecision('effective_leverage').notNull(),
  stopLossExposure: doublePrecision('stop_loss_exposure').notNull(),
  estimatedCosts: doublePrecision('estimated_costs').notNull(),
  remainingCapital: doublePrecision('remaining_capital').notNull(),
  rewardToRisk: doublePrecision('reward_to_risk'),
  governanceStatus: text('governance_status').notNull(), // APPROVED | BLOCKED
  breachesJson: jsonb('breaches_json').notNull(),
  warningsJson: jsonb('warnings_json').notNull(),
  inputsJson: jsonb('inputs_json').notNull(),
  outputsJson: jsonb('outputs_json').notNull(),
  createdBy: text('created_by').notNull().default('researcher'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const portfolioExposureState = pgTable('portfolio_exposure_state', {
  id: serial('id').primaryKey(),
  configKey: text('config_key').notNull().unique(),
  configJson: jsonb('config_json').notNull(),
  updatedBy: text('updated_by').notNull().default('researcher'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Additional Broker & Reference Data Integrations
// SECURITY: broker_accounts stores ONLY non-secret metadata & MetaApi account reference IDs.
// MetaApi API token lives exclusively in server-side process.env.METAAPI_TOKEN.
export const brokerAccounts = pgTable('broker_accounts', {
  id: serial('id').primaryKey(),
  accountId: text('account_id').notNull().unique(), // AXIOM internal UUID/slug
  ownerUid: text('owner_uid').notNull(), // Authenticated principal UID (strict ownership enforced)
  ownerEmail: text('owner_email').notNull(),
  metaApiAccountId: text('metaapi_account_id').notNull(), // External MetaApi account ID (never credential/token)
  displayName: text('display_name').notNull(),
  brokerName: text('broker_name').notNull(),
  platform: text('platform').notNull(), // MT4 | MT5
  region: text('region').notNull().default('new-york'),
  environment: text('environment').notNull().default('DEMO'), // DEMO | LIVE
  readOnly: boolean('read_only').notNull().default(true), // Always enforced true in research build
  connectionStatus: text('connection_status').notNull().default('DISCONNECTED'), // CONNECTED | DEPLOYING | DISCONNECTED | ERROR | TOKEN_MISSING
  lastSyncAt: timestamp('last_sync_at', { withTimezone: true }),
  currency: text('currency'),
  balance: doublePrecision('balance'),
  equity: doublePrecision('equity'),
  margin: doublePrecision('margin'),
  freeMargin: doublePrecision('free_margin'),
  leverage: integer('leverage'),
  lastError: text('last_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const referenceRateObservations = pgTable('reference_rate_observations', {
  id: serial('id').primaryKey(),
  observationKey: text('observation_key').notNull().unique(), // provider|base|quote|obsDate
  provider: text('provider').notNull(), // FRANKFURTER_MCP | FAWAZAHMED0_API
  baseAsset: text('base_asset').notNull(),
  quoteAsset: text('quote_asset').notNull(),
  assetClass: text('asset_class').notNull().default('FIAT'), // FIAT | METAL | CRYPTO
  rate: doublePrecision('rate').notNull(),
  observationDate: text('observation_date').notNull(), // YYYY-MM-DD
  sourceEndpoint: text('source_endpoint').notNull(),
  sourceVersion: text('source_version').notNull(),
  dataFreshness: text('data_freshness').notNull().default('DAILY_REFERENCE'),
  providerDetailJson: jsonb('provider_detail_json'),
  retrievedAt: timestamp('retrieved_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dataSourceRegistry = pgTable('data_source_registry', {
  id: serial('id').primaryKey(),
  sourceKey: text('source_key').notNull().unique(), // namespace:symbol
  canonicalSymbol: text('canonical_symbol').notNull(),
  instrumentType: text('instrument_type').notNull(), // SPOT_CRYPTO | PERP_FUTURES | FX_PAIR | METAL | REFERENCE_PAIR | BROKER_CFD
  assetClass: text('asset_class').notNull(), // CRYPTO | FX | METAL | EQUITY_INDEX
  provider: text('provider').notNull(), // BINANCE_SPOT | BINANCE_FUTURES | METAAPI_MT | FRANKFURTER_MCP | FAWAZAHMED0_API | IBKR_TWS
  marketVenue: text('market_venue').notNull(),
  dataType: text('data_type').notNull(), // TRADE_TICKS | BROKER_QUOTES | REFERENCE_RATE_DAILY | RESERVED
  quoteCurrency: text('quote_currency').notNull(),
  updateFrequency: text('update_frequency').notNull(), // REALTIME_WS | POLL_REST | DAILY_EOD | NOT_CONNECTED
  lastObservationAt: timestamp('last_observation_at', { withTimezone: true }),
  lastPrice: doublePrecision('last_price'),
  connectionState: text('connection_state').notNull().default('NOT_CONNECTED'),
  historicalAvailable: boolean('historical_available').notNull().default(false),
  metadataJson: jsonb('metadata_json'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});


