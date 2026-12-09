import express from 'express';
import { authenticateUser } from '../middleware/auth.js';

const router = express.Router();

// GET /api/notifications - Retrieve notifications for current user / admin role
router.get('/', authenticateUser, async (req, res) => {
  try {
    const db = req.supabase;
    let query = db
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(25);

    if (req.profile.role === 'admin') {
      query = query.or(`recipient_id.eq.${req.profile.id},recipient_role.eq.admin`);
    } else {
      query = query.eq('recipient_id', req.profile.id);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({
      success: true,
      notifications: (data || []).map((n) => ({
        id: n.id,
        recipientId: n.recipient_id,
        recipientRole: n.recipient_role,
        type: n.type,
        title: n.title,
        message: n.message,
        proposalId: n.proposal_id,
        actorId: n.actor_id,
        isRead: Boolean(n.is_read),
        readAt: n.read_at,
        createdAt: n.created_at
      }))
    });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve notifications.' });
  }
});

// PATCH /api/notifications/read-all - Mark all visible notifications as read
router.patch('/read-all', authenticateUser, async (req, res) => {
  try {
    const db = req.supabase;
    const now = new Date().toISOString();

    let query = db
      .from('notifications')
      .update({ is_read: true, read_at: now })
      .eq('is_read', false);

    if (req.profile.role === 'admin') {
      query = query.or(`recipient_id.eq.${req.profile.id},recipient_role.eq.admin`);
    } else {
      query = query.eq('recipient_id', req.profile.id);
    }

    const { error } = await query;
    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error('Error marking all notifications as read:', err);
    return res.status(500).json({ success: false, error: 'Failed to update notifications.' });
  }
});

// PATCH /api/notifications/:id/read - Mark a single notification as read
router.patch('/:id/read', authenticateUser, async (req, res) => {
  try {
    const { id } = req.params;
    const db = req.supabase;
    const now = new Date().toISOString();

    const { error } = await db
      .from('notifications')
      .update({ is_read: true, read_at: now })
      .eq('id', id);

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }

    return res.json({ success: true });
  } catch (err) {
    console.error('Error marking notification as read:', err);
    return res.status(500).json({ success: false, error: 'Failed to update notification.' });
  }
});

export default router;
