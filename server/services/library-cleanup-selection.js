'use strict';
const GROUPED_POLICY = 'grouped';
const grouped = input => input?.policy === GROUPED_POLICY;
function cleanupRelations(input = {}) {
  const allowed = grouped(input) ? ['duplicate-copy','superseded','alternate-edition'] : ['duplicate-copy','superseded'];
  return Array.isArray(input.relations) ? [...new Set(input.relations.filter(value => allowed.includes(value)))] : allowed;
}
function cleanupSelection(plan, relations, policy = 'verified') {
  return (plan.verificationGroups || plan.groups).flatMap(group => group.candidates.flatMap(candidate => {
    if (relations.includes(candidate.relation)) return [{ canonical:group.canonical,candidate,groupId:group.groupId,title:group.title }];
    if (policy !== GROUPED_POLICY && relations.includes('duplicate-copy') && candidate.bytes === group.canonical.bytes)
      return [{ canonical:group.canonical,candidate:{...candidate,relation:'duplicate-copy'},groupId:group.groupId,title:group.title }];
    return [];
  }));
}
module.exports = { GROUPED_POLICY, grouped, cleanupRelations, cleanupSelection };
