const express = require('express');
const router = express.Router();
const { getDB } = require('../database/init');
const { authenticateJWT } = require('../middleware/auth');

router.use(authenticateJWT);

// Get cart API with color and size information
router.get('/', async (req, res) => {
    const pool = getDB();

    const query = `
        SELECT c.*, p.name, p.price, p.image, p.discount, p.originalPrice,
               pc.colorName, pc.colorCode, pc.price as colorPrice, pc.stock as colorStock, pc.image as colorImage,
               ps.sizeName, ps.sizeCode, ps.price as sizePrice, ps.stock as sizeStock
        FROM cart c 
        JOIN products p ON c.productId = p.id
        LEFT JOIN product_colors pc ON c.colorId = pc.id
        LEFT JOIN product_sizes ps ON c.sizeId = ps.id
        WHERE c.userId = ?
    `;

    try {
        const [rows] = await pool.execute(query, [req.user.id]);
        const normalized = rows.map(r => ({
            ...r,
            price: r.price != null ? Number(r.price) : 0,
            originalPrice: r.originalPrice != null ? Number(r.originalPrice) : null,
            discount: r.discount != null ? Number(r.discount) : 0,
            colorPrice: r.colorPrice != null ? Number(r.colorPrice) : null,
            colorStock: r.colorStock != null ? Number(r.colorStock) : 0,
            sizePrice: r.sizePrice != null ? Number(r.sizePrice) : null,
            sizeStock: r.sizeStock != null ? Number(r.sizeStock) : 0,
        }));
        res.json(normalized);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Add to cart with stock validation
router.post('/', async (req, res) => {
    const { productId, quantity, colorId, sizeId } = req.body;
    const userId = req.user.id;
    if (!productId) {
        return res.status(400).json({ error: 'ProductId required' });
    }

    const pool = getDB();
    const addedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');

    try {
        if (colorId || sizeId) {
            // Validate variant-specific stock
            let variantStock = null;
            let variantType = '';
            
            if (sizeId) {
                    const [sizeRows] = await pool.execute("SELECT stock FROM product_sizes WHERE id = ? AND productId = ?", [sizeId, productId]);
                if (sizeRows.length > 0) {
                    variantStock = sizeRows[0].stock;
                    variantType = 'size';
                }
            }
            
            if (colorId) {
                    const [colorRows] = await pool.execute("SELECT stock FROM product_colors WHERE id = ? AND productId = ?", [colorId, productId]);
                if (colorRows.length > 0) {
                    variantStock = colorRows[0].stock;
                    variantType = 'color';
                }
            }

            if (variantStock === null) {
                return res.status(404).json({ error: `${variantType || 'Variant'} not found` });
            }

            const requestedQty = quantity || 1;

            // Check if item exists with same color and size (null-safe for both MySQL and SQLite)
            const [cartRows] = await pool.execute(
                `SELECT * FROM cart
                 WHERE userId = ? AND productId = ?
                   AND (colorId = ? OR (colorId IS NULL AND ? IS NULL))
                   AND (sizeId = ? OR (sizeId IS NULL AND ? IS NULL))`,
                [userId, productId, colorId || null, colorId || null, sizeId || null, sizeId || null]
            );
            const row = cartRows[0];

            if (row) {
                const newQty = row.quantity + requestedQty;
                if (newQty > variantStock) {
                    return res.status(400).json({
                        error: `Insufficient stock. Only ${variantStock} available.`,
                        availableStock: variantStock
                    });
                }
                await pool.execute("UPDATE cart SET quantity = ? WHERE id = ?", [newQty, row.id]);
                res.json({ success: true, message: 'Cart updated' });
            } else {
                if (requestedQty > variantStock) {
                    return res.status(400).json({
                        error: `Insufficient stock. Only ${variantStock} available.`,
                        availableStock: variantStock
                    });
                }
                await pool.execute(
                    "INSERT INTO cart (userId, productId, quantity, colorId, sizeId, addedAt) VALUES (?, ?, ?, ?, ?, ?)",
                    [userId, productId, requestedQty, colorId || null, sizeId || null, addedAt]
                );
                res.json({ success: true, message: 'Item added to cart' });
            }
        } else {
            const requestedQty = quantity || 1;
            const [productRows] = await pool.execute("SELECT stock FROM products WHERE id = ?", [productId]);
            if (productRows.length === 0) {
                return res.status(404).json({ error: 'Product not found' });
            }
            const productStock = productRows[0].stock;

            const [cartRows] = await pool.execute(
                "SELECT * FROM cart WHERE userId = ? AND productId = ? AND colorId IS NULL AND sizeId IS NULL",
                [userId, productId]
            );
            const row = cartRows[0];

            if (row) {
                const newQty = row.quantity + requestedQty;
                if (productStock !== null && newQty > productStock) {
                    return res.status(400).json({
                        error: `Insufficient stock. Only ${productStock} available.`,
                        availableStock: productStock
                    });
                }
                await pool.execute("UPDATE cart SET quantity = ? WHERE id = ?", [newQty, row.id]);
                res.json({ success: true, message: 'Cart updated' });
            } else {
                if (productStock !== null && requestedQty > productStock) {
                    return res.status(400).json({
                        error: `Insufficient stock. Only ${productStock} available.`,
                        availableStock: productStock
                    });
                }
                await pool.execute(
                    "INSERT INTO cart (userId, productId, quantity, colorId, sizeId, addedAt) VALUES (?, ?, ?, NULL, NULL, ?)",
                    [userId, productId, requestedQty, addedAt]
                );
                res.json({ success: true, message: 'Item added to cart' });
            }
        }
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Update cart item with stock validation
router.put('/:id', async (req, res) => {
    const { quantity } = req.body;
    const { id } = req.params;

    if (quantity < 1) {
        return res.status(400).json({ error: 'Quantity must be positive' });
    }

    const pool = getDB();

    try {
        const [cartRows] = await pool.execute(`
            SELECT c.*, pc.stock AS colorStock, ps.stock AS sizeStock, p.stock AS productStock
            FROM cart c 
            JOIN products p ON c.productId = p.id
            LEFT JOIN product_colors pc ON c.colorId = pc.id 
            LEFT JOIN product_sizes ps ON c.sizeId = ps.id
            WHERE c.id = ? AND c.userId = ?
        `, [id, req.user.id]);
        
        const cartItem = cartRows[0];

        if (!cartItem) {
            return res.status(404).json({ error: 'Cart item not found' });
        }

        const availableStock = cartItem.colorId
            ? cartItem.colorStock
            : (cartItem.sizeId ? cartItem.sizeStock : cartItem.productStock);

        if (availableStock !== null && availableStock !== undefined && quantity > availableStock) {
            return res.status(400).json({
                error: `Insufficient stock. Only ${availableStock} available.`,
                availableStock
            });
        }

        await pool.execute("UPDATE cart SET quantity = ? WHERE id = ? AND userId = ?", [quantity, id, req.user.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Remove item
router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    const pool = getDB();
    try {
        await pool.execute("DELETE FROM cart WHERE id = ? AND userId = ?", [id, req.user.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Clear cart
router.delete('/', async (req, res) => {
    const pool = getDB();
    try {
        await pool.execute("DELETE FROM cart WHERE userId = ?", [req.user.id]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

module.exports = router;
