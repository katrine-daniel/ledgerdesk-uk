import type { Db } from '../db/database'
import type { UserView } from '@shared/ipc-contract'

/** Everything a service call needs: the database and who is acting. */
export interface ServiceContext {
  db: Db
  user: UserView
}
