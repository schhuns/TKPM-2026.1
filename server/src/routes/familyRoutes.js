const express = require('express');
const { all, get, run } = require('../db/database');
const { authenticateToken } = require('../middleware/auth');
const { approveJoinRequest, deleteFamilyGroup } = require('../utils/familyMembership');

const router = express.Router();
const MEMBER_ROLES = ['homemaker', 'family_member'];
router.use(authenticateToken);

function currentFamily(userId) {
  return get(
    `SELECT fg.id, fg.name, fg.invite_code
     FROM family_groups fg
     JOIN family_members fm ON fm.family_id = fg.id
     JOIN users u ON u.id = fm.user_id
     WHERE fm.user_id = ? AND u.role != 'admin'
     ORDER BY fm.joined_at ASC
     LIMIT 1`,
    [userId]
  );
}

function getJoinRequest(id) {
  return get(
    `SELECT r.*, u.name, u.email, fg.name AS family_name
     FROM family_join_requests r
     JOIN users u ON u.id = r.user_id
     JOIN family_groups fg ON fg.id = r.family_id
     WHERE r.id = ?`,
    [id]
  );
}

function canManageFamily(req, familyId) {
  if (req.user.role === 'admin') return true;
  return req.user.role === 'homemaker' && Boolean(get(
    `SELECT 1 FROM family_members
     WHERE family_id = ? AND user_id = ?`,
    [familyId, req.user.id]
  ));
}

function familyMemberCount(familyId) {
  return get(
    `SELECT COUNT(*) AS count
     FROM family_members fm
     JOIN users u ON u.id = fm.user_id
     WHERE fm.family_id = ? AND u.role != 'admin'`,
    [familyId]
  ).count;
}

function validRole(role) {
  return MEMBER_ROLES.includes(role);
}

router.post('/join', (req, res) => {
  const inviteCode = typeof req.body.inviteCode === 'string' ? req.body.inviteCode.trim().toUpperCase() : '';
  const requestedRole = req.body.role;
  if (!inviteCode) return res.status(400).json({ error: 'Invite code is required' });
  if (!validRole(requestedRole)) {
    return res.status(400).json({ error: 'Choose Homemaker or Family Member as your role' });
  }
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'Administrators oversee all families and do not join family groups' });
  }

  const family = get(`SELECT id, name, invite_code FROM family_groups WHERE UPPER(invite_code) = ?`, [inviteCode]);
  if (!family) return res.status(404).json({ error: 'Invalid invite code' });

  const current = currentFamily(req.user.id);
  if (current) {
    return res.status(409).json({
      error: current.id === family.id ? 'You are already in this family' : 'Leave your current family before joining another'
    });
  }

  const existingRequest = get(
    `SELECT id, status FROM family_join_requests
     WHERE family_id = ? AND user_id = ? AND status IN ('invited', 'pending')`,
    [family.id, req.user.id]
  );
  if (existingRequest) {
    return res.status(409).json({
      error: existingRequest.status === 'invited'
        ? 'This family has already invited you'
        : 'Your request to join this family is already awaiting approval'
    });
  }

  const requestId = run(
    `INSERT INTO family_join_requests (family_id, user_id, requested_role, requested_by, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [family.id, req.user.id, requestedRole, req.user.id]
  );
  res.status(202).json({
    message: `Your request to join ${family.name} is waiting for a homemaker's approval`,
    requestId,
    family
  });
});

router.post('/invitations', (req, res) => {
  const family = currentFamily(req.user.id);
  if (!family) return res.status(409).json({ error: 'Join or create a family before inviting someone' });
  if (!canManageFamily(req, family.id)) {
    return res.status(403).json({ error: 'Only a homemaker in your family can invite people' });
  }

  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  if (!email) return res.status(400).json({ error: 'Email address is required' });
  const invitee = get(`SELECT id, name, email, role FROM users WHERE LOWER(email) = LOWER(?)`, [email]);
  if (!invitee) return res.status(404).json({ error: 'No registered account uses that email address' });
  if (invitee.role === 'admin') {
    return res.status(409).json({ error: 'Administrators oversee all families and are not family members' });
  }
  if (invitee.id === req.user.id) return res.status(400).json({ error: 'You are already a member of this family' });

  const existingMembership = get(`SELECT family_id FROM family_members WHERE user_id = ?`, [invitee.id]);
  if (existingMembership?.family_id === family.id) {
    return res.status(409).json({ error: 'That person is already a member of this family' });
  }
  const existingRequest = get(
    `SELECT id FROM family_join_requests
     WHERE family_id = ? AND user_id = ? AND status IN ('invited', 'pending')`,
    [family.id, invitee.id]
  );
  if (existingRequest) return res.status(409).json({ error: 'An invitation or join request is already open for that person' });

  const invitationId = run(
    `INSERT INTO family_join_requests (family_id, user_id, requested_by, status)
     VALUES (?, ?, ?, 'invited')`,
    [family.id, invitee.id, req.user.id]
  );
  res.status(201).json({ message: `Invitation sent to ${invitee.email}`, invitationId });
});

router.post('/invitations/:id/accept', (req, res) => {
  if (req.user.role === 'admin') {
    return res.status(403).json({ error: 'Administrators oversee all families and do not join family groups' });
  }
  const id = Number(req.params.id);
  const role = req.body.role;
  if (!validRole(role)) {
    return res.status(400).json({ error: 'Choose Homemaker or Family Member as your role' });
  }
  const invitation = getJoinRequest(id);
  if (!invitation || invitation.user_id !== req.user.id || invitation.status !== 'invited') {
    return res.status(404).json({ error: 'Family invitation not found' });
  }
  if (currentFamily(req.user.id)) {
    return res.status(409).json({ error: 'Leave your current family before accepting another invitation' });
  }
  run(
    `UPDATE family_join_requests
     SET requested_role = ?, status = 'pending', updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [role, id]
  );
  res.status(202).json({ message: `Your request to join ${invitation.family_name} is waiting for a homemaker's approval` });
});

router.delete('/requests/:id', (req, res) => {
  const id = Number(req.params.id);
  const request = getJoinRequest(id);
  if (!request || request.user_id !== req.user.id || !['invited', 'pending'].includes(request.status)) {
    return res.status(404).json({ error: 'Open family request not found' });
  }
  run(
    `UPDATE family_join_requests SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [id]
  );
  res.json({ message: 'Family request cancelled' });
});

router.post('/join-requests/:id/approve', (req, res) => {
  const request = getJoinRequest(Number(req.params.id));
  if (!request || request.status !== 'pending') {
    return res.status(404).json({ error: 'Pending family request not found' });
  }
  if (!canManageFamily(req, request.family_id)) {
    return res.status(403).json({ error: 'Only a homemaker in this family can approve join requests' });
  }
  const membership = currentFamily(request.user_id);
  if (membership && membership.id !== request.family_id) {
    return res.status(409).json({ error: 'This person must leave their current family before joining another' });
  }
  approveJoinRequest(request, req.user.id);
  res.json({ message: `${request.name} joined ${request.family_name}` });
});

router.post('/join-requests/:id/reject', (req, res) => {
  const request = getJoinRequest(Number(req.params.id));
  if (!request || request.status !== 'pending') {
    return res.status(404).json({ error: 'Pending family request not found' });
  }
  if (!canManageFamily(req, request.family_id)) {
    return res.status(403).json({ error: 'Only a homemaker in this family can reject join requests' });
  }
  run(
    `UPDATE family_join_requests SET status = 'rejected', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [request.id]
  );
  res.json({ message: `Request from ${request.name} rejected` });
});

router.delete('/members/:userId', (req, res) => {
  const targetId = Number(req.params.userId);
  const family = currentFamily(req.user.id);
  if (!family) return res.status(404).json({ error: 'You are not in a family' });
  if (!canManageFamily(req, family.id)) {
    return res.status(403).json({ error: 'Only a homemaker in your family can remove members' });
  }
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'Use Leave Family to remove yourself' });
  }
  const membership = get(
    `SELECT id FROM family_members WHERE family_id = ? AND user_id = ?`,
    [family.id, targetId]
  );
  if (!membership) return res.status(404).json({ error: 'Family member not found' });
  run(`DELETE FROM family_members WHERE id = ?`, [membership.id]);
  res.json({ message: 'Family member removed' });
});

router.delete('/membership', (req, res) => {
  const family = currentFamily(req.user.id);
  if (!family) return res.status(404).json({ error: 'You are not in a family' });
  const memberCount = familyMemberCount(family.id);
  if (memberCount <= 1) {
    return res.status(409).json({ error: 'You are the only family member. Delete the family group instead.' });
  }
  run(`DELETE FROM family_members WHERE family_id = ? AND user_id = ?`, [family.id, req.user.id]);
  res.json({ message: `You left ${family.name}` });
});

router.delete('/', (req, res) => {
  const family = currentFamily(req.user.id);
  if (!family) return res.status(404).json({ error: 'You are not in a family' });
  const memberCount = familyMemberCount(family.id);
  if (memberCount !== 1) {
    return res.status(403).json({ error: 'A family group can only be deleted by its sole member' });
  }
  deleteFamilyGroup(family.id);
  res.json({ message: `Family group ${family.name} deleted` });
});

module.exports = router;
