const { all, run } = require('../db/database');
const foodRepo = require('../repositories/FoodInventoryRepository');

class ExpirationReminderService {
  /**
   * Checks for items expiring within 3 days and returns active alerts.
   */
  async getExpirationAlerts({ familyId, userId }) {
    const expiring = await foodRepo.findExpiringSoon({ familyId, userId, days: 3 });
    const today = new Date().toISOString().split('T')[0];

    return expiring.map(item => {
      const diffMs = new Date(item.expiration_date) - new Date(today);
      const daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      return {
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        expirationDate: item.expiration_date,
        daysLeft,
        urgency: daysLeft <= 0 ? 'expired' : daysLeft <= 1 ? 'critical' : 'warning',
        message: daysLeft <= 0
          ? `${item.name} has expired (${item.expiration_date})!`
          : `${item.name} (${item.quantity} ${item.unit}) expires in ${daysLeft} day(s).`
      };
    });
  }

  /**
   * Background queue job: logs reminder notifications for expiring items.
   */
  async runReminderSweep() {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() + 3);
    const cutoff = cutoffDate.toISOString().split('T')[0];

    const expiringAll = await all(
      `SELECT fi.*, fc.name AS category, u.abbreviation AS unit
       FROM fridge_items fi
       JOIN food_categories fc ON fc.id = fi.category_id
       JOIN units u ON u.id = fi.unit_id
       WHERE fi.status = 'available' AND fi.expiration_date <= $1`,
      [cutoff]
    );

    for (const item of expiringAll) {
      const msg = `Reminder: ${item.name} expires on ${item.expiration_date}. Consider using it soon!`;
      const existing = await all(
        `SELECT id FROM notifications WHERE user_id = $1 AND message = $2 AND is_read = 0`,
        [item.user_id, msg]
      );
      if (existing.length === 0) {
        await run(
          `INSERT INTO notifications (user_id, family_id, type, message) VALUES ($1, $2, 'expiration_alert', $3)`,
          [item.user_id, item.family_id, msg]
        );
      }
    }
    return expiringAll.length;
  }
}

module.exports = new ExpirationReminderService();
