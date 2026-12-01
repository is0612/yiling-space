/** Compare the configured QQ owner with the account supplied by the OneBot event. */
export function isOwnerActor(ownerQq: string | null | undefined, actorUid: string | null | undefined): boolean {
  const owner = ownerQq?.trim();
  return Boolean(owner) && actorUid === owner;
}
