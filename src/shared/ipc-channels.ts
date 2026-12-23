/** Plain list of IPC channels (no dependencies) so the sandboxed preload script can import it. */
export const IPC_CHANNEL_NAMES = [
  'app:info',
  'settings:get',
  'settings:setBeginnerMode',
  'users:list',
  'users:listAll',
  'users:save',
  'users:setActive',
  'users:switch',
  'company:list',
  'company:get',
  'company:create',
  'company:update',
  'company:switch',
  'company:archive',
  'company:financialYears',
  'company:addFinancialYear',
  'company:setPeriodLock',
  'company:resetTrainingCompany',
  'audit:list',
  'audit:record'
] as const
