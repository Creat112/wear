require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { initDB } = require('./database/init');

const PORT = process.env.PORT || 3000;

const parseAllowedOrigins = () => {
    const raw = [process.env.CORS_ORIGIN, process.env.FRONTEND_URL]
        .filter(Boolean)
        .join(',');
    return raw
        .split(',')
        .map(origin => origin.trim().replace(/\/+$/, ''))
        .filter(Boolean);
};

const createApp = () => {
    const app = express();
    const allowedOrigins = parseAllowedOrigins();

    app.set('trust proxy', 1);

    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        next();
    });

    app.use(cors({
        origin: (origin, callback) => {
            if (!origin) return callback(null, true);
            const normalized = origin.replace(/\/+$/, '');
            if (allowedOrigins.includes(normalized)) {
                return callback(null, true);
            }
            if (
                allowedOrigins.length === 0 &&
                process.env.NODE_ENV !== 'production' &&
                /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized)
            ) {
                return callback(null, true);
            }
            if (allowedOrigins.length === 0 && process.env.NODE_ENV !== 'production') {
                return callback(null, true);
            }
            return callback(new Error('Origin not allowed by CORS'));
        },
        credentials: true
    }));

    app.use(express.json({ limit: '50mb' }));
    app.use(express.urlencoded({ limit: '50mb', extended: true }));

    app.use((req, res, next) => {
        if (process.env.NODE_ENV !== 'test') {
            console.log(`${req.method} ${req.url}`);
        }
        next();
    });

    const authRoutes = require('./routes/auth');
    const productRoutes = require('./routes/products');
    const cartRoutes = require('./routes/cart');
    const paymentRoutes = require('./routes/payment');
    const discountRoutes = require('./routes/discount');
    const businessRulesRoutes = require('./routes/business-rules');
    const healthRoutes = require('./routes/health');

    app.use('/api/auth', authRoutes);
    app.use('/api/products', productRoutes);
    app.use('/api/cart', cartRoutes);
    app.use('/api/orders', require('./routes/orders'));
    app.use('/api/orders', require('./routes/order-phone'));
    app.use('/api/payment', paymentRoutes);
    app.use('/api/discounts', discountRoutes);
    app.use('/api/business-rules', businessRulesRoutes);
    app.use('/api/health', healthRoutes);

    const backendProductsDir = path.join(__dirname, 'products');
    const legacyProductsDir = path.join(__dirname, '../products');
    const productsDir = fs.existsSync(backendProductsDir) ? backendProductsDir : legacyProductsDir;
    if (fs.existsSync(productsDir)) {
        app.use('/products', express.static(productsDir));
    }

    if (process.env.SERVE_FRONTEND === 'true') {
        const frontendDir = path.join(__dirname, '../frontend');
        if (fs.existsSync(frontendDir)) {
            app.use(express.static(frontendDir));
            app.get('*', (req, res, next) => {
                if (req.path.startsWith('/api/')) return next();
                res.sendFile(path.join(frontendDir, 'index.html'));
            });
        }
    }

    app.get('/', (req, res) => {
        res.json({
            service: 'SAVX Store API',
            status: 'running',
            health: '/api/health'
        });
    });

    app.use((req, res) => {
        res.status(404).json({ error: 'Endpoint not found' });
    });

    return app;
};

const app = createApp();

const startServer = async () => {
    await initDB();

    if (!process.env.VERCEL) {
        app.listen(PORT, '0.0.0.0', () => {
            console.log(`Server is running on port ${PORT}`);
        });
    }
};

if (require.main === module) {
    startServer().catch((error) => {
        console.error('Failed to start server:', error);
        process.exit(1);
    });
}

module.exports = app;
